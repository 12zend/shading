import frameMethods from '../MovieFrameRenderer';

import {BLEND_MODES} from './constants';
import {programSources, vertex} from './shaders';

// Effects are not part of the core engine. Plugins extend every engine class with methods and add named
// fragment programs through the registries below. Registrations stack, so disposing one plugin restores whatever
// an earlier plugin had installed under the same name.
const engineExtensions = [];
const engineClasses = new Set();
const liveEngines = new Set();
const programRegistry = new Map();

const applyExtension = (Engine, extension) => {
    for (const name of Object.keys(extension.methods)) {
        if (!Object.prototype.hasOwnProperty.call(extension.saved, name)) extension.saved[name] = new Map();
        const saved = extension.saved[name];
        if (!saved.has(Engine)) {
            saved.set(Engine, Object.prototype.hasOwnProperty.call(Engine.prototype, name) ?
                {value: Engine.prototype[name]} : null);
        }
        Engine.prototype[name] = extension.methods[name];
    }
};

const removeExtension = (Engine, extension) => {
    for (const name of Object.keys(extension.methods).reverse()) {
        if (Engine.prototype[name] !== extension.methods[name]) continue;
        // A later extension that replaced this method keeps it; otherwise fall back to the next
        // registration still active or to the original prototype member.
        const replacement = engineExtensions.slice().reverse()
            .find(other => other !== extension && Object.prototype.hasOwnProperty.call(other.methods, name));
        if (replacement) {
            Engine.prototype[name] = replacement.methods[name];
            continue;
        }
        const saved = extension.saved[name] && extension.saved[name].get(Engine);
        if (saved) Engine.prototype[name] = saved.value;
        else delete Engine.prototype[name];
    }
};

/**
 * Add methods to every PenFX engine class, including classes created later.
 * @param {object} options Extension options.
 * @param {object} [options.methods] Prototype methods keyed by name.
 * @param {Function} [options.onResize] Called with the engine when its work buffers are recreated.
 * @returns {Function} Disposer that removes the extension.
 */
const registerEngineExtension = (options = {}) => {
    const extension = {
        methods: Object.assign({}, options.methods || {}),
        onResize: typeof options.onResize === 'function' ? options.onResize : null,
        saved: {}
    };
    engineExtensions.push(extension);
    for (const Engine of engineClasses) applyExtension(Engine, extension);
    let disposed = false;
    return () => {
        if (disposed) return;
        disposed = true;
        const index = engineExtensions.indexOf(extension);
        if (index >= 0) engineExtensions.splice(index, 1);
        for (const Engine of engineClasses) removeExtension(Engine, extension);
    };
};

const activeProgram = name => {
    const stack = programRegistry.get(name);
    return stack && stack.length ? stack[stack.length - 1] : null;
};

const syncProgram = name => {
    const entry = activeProgram(name);
    for (const engine of liveEngines) engine._setBaseProgram(name, entry ? entry.source : null);
};

/**
 * Register a named fragment program for PenFX effects.
 * @param {string} name Program slot used with engine._program(name).
 * @param {string} source GLSL ES 1.00 fragment shader.
 * @param {object} [options] Program options.
 * @param {Function} [options.boundsPadding] (uniforms) => pixels of padding when the program only reads the
 * neighbourhood of each pixel, or null when it must process the whole surface. Grouped effects then render only
 * inside the group's drawn bounds.
 * @returns {Function} Disposer.
 */
const registerEngineProgram = (name, source, options = {}) => {
    const key = String(name);
    if (Object.prototype.hasOwnProperty.call(programSources, key)) {
        throw new Error(`PenFX program ${key} is reserved by the core engine.`);
    }
    const entry = {
        source: String(source),
        boundsPadding: typeof options.boundsPadding === 'function' ? options.boundsPadding : null
    };
    if (!programRegistry.has(key)) programRegistry.set(key, []);
    programRegistry.get(key).push(entry);
    syncProgram(key);
    let disposed = false;
    return () => {
        if (disposed) return;
        disposed = true;
        const stack = programRegistry.get(key) || [];
        const index = stack.indexOf(entry);
        if (index >= 0) stack.splice(index, 1);
        if (!stack.length) programRegistry.delete(key);
        syncProgram(key);
    };
};

const getRegisteredProgramNames = () => Array.from(programRegistry.keys());

// Effect shaders work in stage pixels so they look the same at every display resolution. gl_FragCoord counts
// physical buffer pixels, so programs that read it get a stage-pixel version through this uniform instead.
const FRAG_COORD_SCALE_UNIFORM = 'shading_fragCoordScale';
const FRAG_COORD_PATTERN = /\bgl_FragCoord\b/g;

const withStageFragCoord = source => {
    if (!/\bgl_FragCoord\b/.test(source)) return null;
    const lines = source.replace(FRAG_COORD_PATTERN, 'shading_FragCoord').split('\n');
    // Declarations must follow #version and #extension, and must not land inside a conditional block.
    let insertAt = 0;
    let depth = 0;
    let inComment = false;
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index].trim();
        if (inComment) {
            if (line.indexOf('*/') !== -1) inComment = false;
        } else if (line.startsWith('/*')) {
            if (line.indexOf('*/', 2) === -1) inComment = true;
        } else if (line.startsWith('#')) {
            if (/^#\s*if/.test(line)) depth++;
            else if (/^#\s*endif/.test(line)) depth--;
        } else if (line && !line.startsWith('//')) {
            break;
        }
        if (!inComment && depth === 0) insertAt = index + 1;
    }
    lines.splice(insertAt, 0,
        `uniform mediump vec2 ${FRAG_COORD_SCALE_UNIFORM};`,
        `#define shading_FragCoord vec4(gl_FragCoord.xy * ${FRAG_COORD_SCALE_UNIFORM}, gl_FragCoord.zw)`);
    return lines.join('\n');
};

const normalizeOpacity = value => {
    const opacity = Number(value);
    return Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
};

const getBlendIndex = blendMode => Math.max(0, BLEND_MODES.indexOf(String(blendMode || 'normal')));

// A skin holds its framebuffer as a twgl info object or as the WebGL object itself.
const getSurfaceFramebuffer = skin => skin._framebuffer.framebuffer || skin._framebuffer;

// Programs the engine itself draws with. Shader packages cannot replace them.
const CAPTURE_SHADER = `
  precision highp float;
  varying vec2 v_uv;
  uniform sampler2D u_image;
  uniform vec2 u_step;
  void main() {
    vec4 sum = vec4(0.0);
    for (int y = 0; y < 4; y++) {
      for (int x = 0; x < 4; x++) {
        sum += texture2D(u_image, v_uv + (vec2(float(x), float(y)) - 1.5) * 0.25 * u_step);
      }
    }
    gl_FragColor = sum / 16.0;
  }
`;

const SCALED_COPY_SHADER = `
  precision highp float;
  varying vec2 v_uv;
  uniform sampler2D u_image;
  uniform float u_scale;
  void main() { gl_FragColor = texture2D(u_image, v_uv) * u_scale; }
`;

// Accumulated samples can add up to more than 1, and a colour must not exceed its alpha.
const ACCUMULATION_RESOLVE_SHADER = `
  precision highp float;
  varying vec2 v_uv;
  uniform sampler2D u_image;
  uniform float u_opacity;
  void main() {
    vec4 color = clamp(texture2D(u_image, v_uv), 0.0, 1.0);
    gl_FragColor = vec4(min(color.rgb, vec3(color.a)), color.a) * u_opacity;
  }
`;

const GROUP_MASK_SHADER = `
  precision highp float;
  varying vec2 v_uv;
  uniform sampler2D u_image;
  uniform sampler2D u_mask;
  void main() {
    vec4 pixel = texture2D(u_image, v_uv);
    float alpha = min(pixel.a, texture2D(u_mask, v_uv).a);
    gl_FragColor = pixel.a > 0.0 ? pixel * (alpha / pixel.a) : vec4(0.0);
  }
`;

const createPenFXEngine = (gl, renderer) => {
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

    class PenFXEngine {
        constructor () {
            this.gl = gl;
            this.renderer = renderer;
            // Keep imported program sources scoped to this VM/renderer. The built-in
            // source table is shared by the module and must remain immutable.
            this.baseProgramSources = Object.assign({}, programSources);
            for (const name of programRegistry.keys()) this.baseProgramSources[name] = activeProgram(name).source;
            this.programSources = Object.assign({}, this.baseProgramSources);
            this.programBoundsPadding = new Map();
            this.programs = Object.create(null);
            this.internalPrograms = new Map();
            this.vertexShader = this._compileShader(gl.VERTEX_SHADER, vertex);
            this.quad = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
                -1, -1, 1, -1, -1, 1, 1, 1
            ]), gl.STATIC_DRAW);
            this.width = 0;
            this.height = 0;
            // Physical work-buffer size is width/height. resolution is the stage size that effect parameters are
            // measured in, and pixelScale converts stage pixels to buffer pixels.
            this.resolution = new Float32Array(2);
            this.pixelScale = 1;
            this.fragCoordScale = new Float32Array([1, 1]);
            this.fragCoordPrograms = new WeakSet();
            this.textures = [];
            this.framebuffers = [];
            this.groupStack = [];
            this.groupBufferPool = [];
            this.accumulationStack = [];
            this.renderPasses = new Map();
            this.matteStack = [];
            this.frameTransaction = null;
            this.blendOpacity = 1;
            this.groupEffectScope = null;
            this.uniformCache = new WeakMap();
            this.positionCache = new WeakMap();
            this.programOverrides = null;
            this.depthTexture = null;
            this.depthSource = null;
            this.depthVersion = -1;
            liveEngines.add(this);
        }

        // Called by the program registry. A custom shader registered over a base slot keeps priority.
        _setBaseProgram (name, source) {
            const previous = this.baseProgramSources[name];
            const customized = Object.prototype.hasOwnProperty.call(this.programSources, name) &&
                this.programSources[name] !== previous;
            if (source === null) delete this.baseProgramSources[name];
            else this.baseProgramSources[name] = source;
            if (customized) return;
            const existingProgram = this.programs[name];
            if (existingProgram) {
                gl.deleteProgram(existingProgram);
                delete this.programs[name];
            }
            if (source === null) delete this.programSources[name];
            else this.programSources[name] = source;
        }

        getProgramSource (name) {
            return this.programSources[name];
        }

        // Plugins that compile a program outside the registry (for example a specialised kernel) can mark it as
        // neighbourhood-local so grouped effects process only the group's drawn bounds.
        setProgramBoundsPadding (program, boundsPadding) {
            if (!program || typeof boundsPadding !== 'function') return;
            if (!this.programBoundsPadding) this.programBoundsPadding = new Map();
            this.programBoundsPadding.set(program, boundsPadding);
        }

        _boundsPaddingFor (program, uniforms) {
            const direct = this.programBoundsPadding && this.programBoundsPadding.get(program);
            if (direct) {
                const padding = direct(uniforms);
                return Number.isFinite(padding) ? this._stagePaddingToPixels(padding) : null;
            }
            const name = Object.keys(this.programs).find(key => this.programs[key] === program);
            if (!name) return null;
            const entry = activeProgram(name);
            const sourceCode = this.programSources[name];
            // An imported package that overrides the slot runs its own GLSL, which may sample anywhere.
            if (!entry || !entry.boundsPadding || !sourceCode || sourceCode.trim() !== entry.source.trim()) return null;
            const padding = entry.boundsPadding(uniforms);
            return Number.isFinite(padding) ? this._stagePaddingToPixels(padding) : null;
        }

        // Bounds padding is measured in stage pixels, like the uniforms it is derived from.
        _stagePaddingToPixels (padding) {
            return Math.ceil(padding * Math.max(1, this.pixelScale || 1));
        }

        dispose () {
            liveEngines.delete(this);
        }

        _compileShader (type, source) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                const message = gl.getShaderInfoLog(shader) || 'Unknown GLSL compile error';
                gl.deleteShader(shader);
                throw new Error(message);
            }
            return shader;
        }

        _createProgram (fragmentSource) {
            const stageSource = withStageFragCoord(String(fragmentSource));
            if (stageSource !== null) {
                try {
                    const program = this._linkProgram(stageSource);
                    this.fragCoordPrograms.add(program);
                    return program;
                } catch (error) {
                    // Unusual preprocessor layouts can reject the injected declaration; keep the shader working.
                }
            }
            return this._linkProgram(fragmentSource);
        }

        _linkProgram (fragmentSource) {
            const fragment = this._compileShader(gl.FRAGMENT_SHADER, fragmentSource);
            const program = gl.createProgram();
            try {
                gl.attachShader(program, this.vertexShader);
                gl.attachShader(program, fragment);
                gl.linkProgram(program);
            } finally {
                gl.deleteShader(fragment);
            }
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
                const message = gl.getProgramInfoLog(program) || 'Unknown GLSL link error';
                gl.deleteProgram(program);
                throw new Error(message);
            }
            return program;
        }

        validateCustomShader (fragmentSource) {
            const program = this._createProgram(fragmentSource);
            gl.deleteProgram(program);
        }

        registerCustomShader (name, fragmentSource) {
            const key = String(name);
            const existingProgram = this.programs[key];
            if (existingProgram) {
                gl.deleteProgram(existingProgram);
                delete this.programs[key];
            }
            this.programSources[key] = String(fragmentSource);
        }

        unregisterCustomShader (name) {
            const key = String(name);
            const existingProgram = this.programs[key];
            if (existingProgram) gl.deleteProgram(existingProgram);
            delete this.programs[key];
            if (Object.prototype.hasOwnProperty.call(this.baseProgramSources, key)) {
                this.programSources[key] = this.baseProgramSources[key];
            } else {
                delete this.programSources[key];
            }
        }

        _program (name) {
            if (this.programOverrides && this.programOverrides[name]) name = this.programOverrides[name];
            let program = this.programs[name];
            if (!program) {
                program = this._createProgram(this.programSources[name]);
                this.programs[name] = program;
            }
            return program;
        }

        // The compiled program of one of the shaders above.
        _internalProgram (source) {
            if (!this.internalPrograms.has(source)) this.internalPrograms.set(source, this._createProgram(source));
            return this.internalPrograms.get(source);
        }

        withProgramOverrides (overrides, callback) {
            const previous = this.programOverrides;
            this.programOverrides = overrides;
            try {
                return callback();
            } finally {
                this.programOverrides = previous;
            }
        }

        _drawSurface () {
            const id = renderer.getMovieBufferId();
            return (typeof id === 'number' && renderer._allSkins[id]) || null;
        }

        _location (program, name) {
            let locations = this.uniformCache.get(program);
            if (!locations) {
                locations = new Map();
                this.uniformCache.set(program, locations);
            }
            if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
            return locations.get(name);
        }

        _position (program) {
            if (!this.positionCache.has(program)) {
                this.positionCache.set(program, gl.getAttribLocation(program, 'a_position'));
            }
            return this.positionCache.get(program);
        }

        _resize (width, height) {
            if (this.width === width && this.height === height) return;
            this.clearFrameBuffer();
            this.clearGroupStack();
            this.clearMatteStack();
            this.clearRenderPasses();
            // Accumulation buffers have the old size: drop them (a sampling block in progress draws nothing).
            this.clearAccumulationStack();
            for (const framebuffer of this.framebuffers) gl.deleteFramebuffer(framebuffer);
            for (const texture of this.textures) gl.deleteTexture(texture);
            this.width = width;
            this.height = height;
            this.resolution[0] = width;
            this.resolution[1] = height;
            this.textures = [];
            this.framebuffers = [];
            for (const extension of engineExtensions) {
                if (extension.onResize) extension.onResize(this);
            }
            const primary = this._createBufferTexture();
            this.textures.push(primary.texture);
            this.framebuffers.push(primary.framebuffer);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        }

        // The Movie surface is the stage size times the display's render quality. Effects measure radii, offsets
        // and centers in stage pixels, so the preview, full screen and export all show the same image.
        _syncStageResolution (skin) {
            const nativeSize = skin && skin._nativeSize;
            const stageWidth = nativeSize && nativeSize[0] > 0 ? nativeSize[0] : this.width;
            const stageHeight = nativeSize && nativeSize[1] > 0 ? nativeSize[1] : this.height;
            this.resolution[0] = stageWidth;
            this.resolution[1] = stageHeight;
            this.pixelScale = stageWidth > 0 ? this.width / stageWidth : 1;
            this.fragCoordScale[0] = this.width > 0 ? stageWidth / this.width : 1;
            this.fragCoordScale[1] = this.height > 0 ? stageHeight / this.height : 1;
        }

        _ensureSecondaryBuffer () {
            if (this.textures.length > 1) return;
            const secondary = this._createBufferTexture();
            this.textures.push(secondary.texture);
            this.framebuffers.push(secondary.framebuffer);
        }

        _prepare (copySource = true, honorBlendOpacity = true) {
            if (honorBlendOpacity && this.blendOpacity <= 0) return null;
            const skin = this._drawSurface();
            if (!skin || !skin._texture || !skin._framebuffer || !skin._size) return null;
            if (typeof renderer._doExitDrawRegion === 'function') renderer._doExitDrawRegion();
            this._resize(skin._size[0], skin._size[1]);
            this._syncStageResolution(skin);
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.SCISSOR_TEST);
            gl.disable(gl.BLEND);
            if (copySource) {
                const source = this._getGroupEffectSource(skin);
                this._render(this._program('copy'), this.framebuffers[0], [{name: 'u_image', texture: source}], {}, []);
            }
            return skin;
        }

        _getGroupEffectSource (skin) {
            const entry = this.groupStack[this.groupStack.length - 1];
            if (this.groupEffectScope !== 'expanded' || !entry || entry.isolated || entry.skin !== skin ||
                skin._texture !== entry.texture) return skin._texture;
            if (!entry.effectSource) entry.effectSource = this._acquireGroupBuffer();
            // Build the expanded input lazily. The group remains isolated while objects are drawn, and only an
            // explicitly expanded effect sees the completed baseline underneath the group's pixels.
            this._renderGroupOver(entry.effectSource.framebuffer, entry.baselineTexture, entry.texture, 0, 1);
            return entry.effectSource.texture;
        }

        _renderGroupOver (framebuffer, baseTexture, effectTexture, blendMode, opacity) {
            // A custom shader package may override the public groupOver binding. This internal pass must always
            // use the built-in compositor, even when it is created while a custom effect's overrides are active.
            this.withProgramOverrides(null, () => this._render(this._program('groupOver'), framebuffer, [
                {name: 'u_base', texture: baseTexture},
                {name: 'u_effect', texture: effectTexture}
            ], {u_blend: blendMode, u_opacity: opacity}, ['u_blend']));
        }

        _finish (skin, effectTexture, blendMode) {
            const blendIndex = BLEND_MODES.indexOf(blendMode);
            if (blendIndex <= 0 && this.blendOpacity >= 1) {
                this._replaceSkin(skin, effectTexture);
                return;
            }
            const target = getSurfaceFramebuffer(skin);
            this._render(this._program('composite'), target, [
                {name: 'u_base', texture: this.textures[0]},
                {name: 'u_effect', texture: effectTexture}
            ], {u_blend: Math.max(0, blendIndex), u_opacity: this.blendOpacity}, ['u_blend']);
            this._markSkinChanged(skin);
        }

        _canRenderDirectly (blendMode) {
            const blendIndex = BLEND_MODES.indexOf(blendMode);
            return blendIndex <= 0 && this.blendOpacity >= 1;
        }

        _isNoOp (mixValue, blendMode) {
            return mixValue <= 0 && BLEND_MODES.indexOf(blendMode) <= 0;
        }

        _renderEffect (skin, program, samplers, uniforms, integerUniforms, blendMode) {
            if (this._canRenderDirectly(blendMode)) {
                const target = getSurfaceFramebuffer(skin);
                this._render(program, target, samplers, uniforms, integerUniforms);
                this._markSkinChanged(skin);
            } else {
                this._ensureSecondaryBuffer();
                this._render(program, this.framebuffers[1], samplers, uniforms, integerUniforms);
                this._finish(skin, this.textures[1], blendMode);
            }
            this._markExpandedGroupOutput(skin);
        }

        _markExpandedGroupOutput (skin) {
            const entry = this.groupStack[this.groupStack.length - 1];
            if (this.groupEffectScope === 'expanded' && entry && !entry.isolated && entry.skin === skin &&
                skin._texture === entry.texture) {
                entry.expandedOutput = true;
            }
        }

        noteDrawBounds (skin, x, y, width, height) {
            const entry = this.groupStack[this.groupStack.length - 1];
            if (!entry || entry.skin !== skin || entry.texture !== skin._texture || !entry.bounds) return;
            const next = [Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y)),
                Math.min(this.width, Math.ceil(x + width)), Math.min(this.height, Math.ceil(y + height))];
            entry.bounds = entry.bounds.length ? [
                Math.min(entry.bounds[0], next[0]), Math.min(entry.bounds[1], next[1]),
                Math.max(entry.bounds[2], next[2]), Math.max(entry.bounds[3], next[3])
            ] : next;
        }

        invalidateDrawBounds (skin) {
            const entry = this.groupStack[this.groupStack.length - 1];
            if (entry && entry.skin === skin && entry.texture === skin._texture) entry.bounds = null;
        }

        _markSkinChanged (skin) {
            this.invalidateDrawBounds(skin);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.activeTexture(gl.TEXTURE0);
            gl.enable(gl.BLEND);
            gl.blendEquation(gl.FUNC_ADD);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            skin._silhouetteDirty = true;
            if (typeof skin.emitWasAltered === 'function') skin.emitWasAltered();
            renderer.dirty = true;
        }

        _replaceSkin (skin, texture) {
            const target = getSurfaceFramebuffer(skin);
            this._render(this._program('copy'), target, [{name: 'u_image', texture}], {}, []);
            this._markSkinChanged(skin);
        }

        _restoreGLState () {
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.activeTexture(gl.TEXTURE0);
            gl.colorMask(true, true, true, true);
            gl.disable(gl.STENCIL_TEST);
            gl.enable(gl.BLEND);
            gl.blendEquation(gl.FUNC_ADD);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }

        _clearTransparent (framebuffer) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.SCISSOR_TEST);
            gl.disable(gl.STENCIL_TEST);
            gl.colorMask(true, true, true, true);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
        }

        drawDefaultBackground (color4f) {
            const skin = this._prepare(false, false);
            if (!skin) return false;
            const target = getSurfaceFramebuffer(skin);
            const background = Array.isArray(color4f) || ArrayBuffer.isView(color4f) ? color4f : [1, 1, 1, 1];
            gl.bindFramebuffer(gl.FRAMEBUFFER, target);
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.SCISSOR_TEST);
            gl.disable(gl.STENCIL_TEST);
            gl.colorMask(true, true, true, true);
            gl.clearColor(background[0], background[1], background[2], background[3]);
            gl.clear(gl.COLOR_BUFFER_BIT);
            this._markSkinChanged(skin);
            return true;
        }

        // Filtering of the bound texture. Work textures are read inside their edges only.
        _configureTexture (filter) {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        }

        // A texture with a framebuffer that draws into it. The framebuffer stays bound.
        _createTarget (width, height, filter, internalFormat = gl.RGBA, type = gl.UNSIGNED_BYTE) {
            const texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, texture);
            this._configureTexture(filter);
            gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
            const framebuffer = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
            return {texture, framebuffer};
        }

        _createBufferTexture () {
            return this._createTarget(this.width, this.height, gl.LINEAR);
        }

        _deleteBuffer ({framebuffer, texture}) {
            gl.deleteFramebuffer(framebuffer);
            gl.deleteTexture(texture);
        }

        /**
         * Make the Movie blocks draw into a buffer instead of the drawing surface. Pen stamps and lines write to
         * _texture/_framebuffer, while the stage samples getTexture(), which keeps returning the surface as it was.
         * The screen therefore never shows the half-drawn buffer, even while Object draws are pending.
         * @param {Skin} skin The drawing surface.
         * @param {object} buffer {framebuffer, texture}.
         * @returns {object} What _unstageSurface needs to put the surface back.
         */
        _stageSurface (skin, buffer) {
            const staged = {
                baselineFramebuffer: skin._framebuffer,
                baselineTexture: skin._texture,
                hadOwnGetTexture: Object.prototype.hasOwnProperty.call(skin, 'getTexture'),
                originalGetTexture: skin.getTexture,
                skin
            };
            this._drawInto(skin, buffer);
            // Inside another staged surface getTexture() already returns what the screen shows.
            if (!staged.hadOwnGetTexture) skin.getTexture = () => staged.baselineTexture;
            this._clearTransparent(buffer.framebuffer);
            this._restoreGLState();
            return staged;
        }

        _drawInto (skin, buffer) {
            skin._texture = buffer.texture;
            skin._framebuffer = {
                attachments: [buffer.texture],
                framebuffer: buffer.framebuffer,
                height: this.height,
                width: this.width
            };
        }

        _unstageSurface ({baselineFramebuffer, baselineTexture, hadOwnGetTexture, originalGetTexture, skin}) {
            skin._texture = baselineTexture;
            skin._framebuffer = baselineFramebuffer;
            this._restoreTextureGetter(skin, hadOwnGetTexture, originalGetTexture);
        }

        _uploadDepthBuffer (depthBuffer) {
            if (!depthBuffer || !depthBuffer.canvas) return null;
            if (!this.depthTexture) this.depthTexture = gl.createTexture();
            if (this.depthSource === depthBuffer.canvas && this.depthVersion === depthBuffer.version) {
                return this.depthTexture;
            }
            gl.bindTexture(gl.TEXTURE_2D, this.depthTexture);
            this._configureTexture(gl.NEAREST);
            const canRestorePixelStore = typeof gl.getParameter === 'function' && typeof gl.pixelStorei === 'function';
            const oldColorConversion = canRestorePixelStore ?
                gl.getParameter(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL) : null;
            const oldFlipY = canRestorePixelStore ? gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL) : null;
            const oldPremultiply = canRestorePixelStore ? gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) : null;
            if (typeof gl.pixelStorei === 'function') {
                gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            }
            try {
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, depthBuffer.canvas);
            } finally {
                if (canRestorePixelStore) {
                    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, oldColorConversion);
                    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, oldFlipY);
                    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, oldPremultiply);
                }
            }
            this.depthSource = depthBuffer.canvas;
            this.depthVersion = depthBuffer.version;
            return this.depthTexture;
        }

        _acquireGroupBuffer () {
            const buffer = this.groupBufferPool.pop();
            if (buffer) return buffer;
            return {...this._createBufferTexture(), width: this.width, height: this.height};
        }

        _releaseGroupBuffer (buffer) {
            const pool = this.groupBufferPool;
            // Retain only a small, bounded amount of idle GPU storage. Live nested groups never share targets.
            const pixels = this.width * this.height;
            const limit = Math.min(8, Math.floor((16 * 1024 * 1024) / Math.max(1, pixels)));
            if (buffer.width === this.width && buffer.height === this.height && pool.length < limit) {
                pool.push(buffer);
            } else {
                this._deleteBuffer(buffer);
            }
        }

        _clearGroupBufferPool () {
            for (const buffer of this.groupBufferPool) {
                this._deleteBuffer(buffer);
            }
            this.groupBufferPool = [];
        }

        beginGroup () {
            const skin = this._prepare(false, false);
            if (!skin) return;
            const buffer = this._acquireGroupBuffer();
            this.groupStack.push({
                ...this._stageSurface(skin, buffer),
                // The area drawn to so far: [left, bottom, right, top], empty before the first draw, or null when
                // it is not known.
                bounds: this.disablePenBounds ? null : [],
                buffer,
                framebuffer: buffer.framebuffer,
                texture: buffer.texture
            });
        }

        endGroup (options = {}) {
            if (!this.groupStack.length) return;
            const entry = this.groupStack.pop();
            const skin = entry.skin;
            const blendIndex = getBlendIndex(options.blendMode);
            const opacity = normalizeOpacity(options.opacity);
            const passName = String(options.passName || '').trim();
            const shouldComposite = options.composite !== false;
            // The pen skin may have been resized or replaced while the group was open. Only composite when the
            // staged texture is still installed so we never render into a stale framebuffer.
            const stillStaged = Boolean(skin) && skin._texture === entry.texture;
            const parentGroup = this.groupStack[this.groupStack.length - 1];
            const parentBounds = parentGroup && parentGroup.bounds;
            if (stillStaged) {
                this._unstageSurface(entry);
                const hasContent = entry.expandedOutput || !entry.bounds || entry.bounds.length > 0;
                if (shouldComposite && hasContent && this._prepare(false, false) === skin) {
                    if (entry.expandedOutput) {
                        // An expanded effect already rendered the baseline into the group result. Composite that
                        // full-frame result against the baseline, rather than applying the group alpha mask again.
                        this._render(this._program('composite'), this.framebuffers[0], [
                            {name: 'u_base', texture: entry.baselineTexture},
                            {name: 'u_effect', texture: entry.texture}
                        ], {u_blend: blendIndex, u_opacity: opacity}, ['u_blend']);
                        this._replaceSkin(skin, this.textures[0]);
                    } else if ((blendIndex === 0 && opacity === 1) ||
                        (!this.disableDirectGroupBlend && typeof gl.blendFuncSeparate === 'function' &&
                            [0, 1, 3].includes(blendIndex))) {
                        // Premultiplied source-over can blend directly into the baseline. This avoids reading
                        // the full baseline into a temporary texture and then copying the result back.
                        gl.enable(gl.BLEND);
                        gl.blendEquation(gl.FUNC_ADD);
                        if (blendIndex === 1) {
                            gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                        } else if (blendIndex === 3) {
                            gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                        } else {
                            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                        }
                        const target = getSurfaceFramebuffer(skin);
                        const samplers = [{name: 'u_image', texture: entry.texture}];
                        if (opacity === 1) {
                            this.withProgramOverrides(null, () => (
                                this._render(this._program('copy'), target, samplers, {}, [])
                            ));
                        } else {
                            this._render(
                                this._internalProgram(SCALED_COPY_SHADER), target, samplers, {u_scale: opacity}, []
                            );
                        }
                        this._markSkinChanged(skin);
                    } else {
                        // Composite the isolated group content over the untouched baseline instead of replacing it,
                        // so the default pen backdrop and earlier drawings survive every group.
                        this._renderGroupOver(
                            this.framebuffers[0], entry.baselineTexture, entry.texture, blendIndex, opacity
                        );
                        this._replaceSkin(skin, this.textures[0]);
                    }
                }
            }
            if (stillStaged && shouldComposite && !entry.expandedOutput && entry.bounds && parentGroup) {
                parentGroup.bounds = parentBounds;
                if (entry.bounds.length) {
                    const [left, bottom, right, top] = entry.bounds;
                    this.noteDrawBounds(skin, left, bottom, right - left, top - bottom);
                }
            }
            if (passName && stillStaged) {
                const previous = this.renderPasses.get(passName);
                if (previous) {
                    this._deleteBuffer(previous);
                }
                this.renderPasses.set(passName, {
                    framebuffer: entry.framebuffer,
                    height: this.height,
                    texture: entry.texture,
                    width: this.width
                });
            } else {
                this._releaseGroupBuffer(entry.buffer);
            }
            if (entry.effectSource) {
                this._releaseGroupBuffer(entry.effectSource);
            }
        }

        // A layer is a group that is returned instead of composited, so the caller can draw it as one object.
        // It starts transparent and stays isolated: expanded effects inside it never sample the frame below.
        beginLayer () {
            const depth = this.groupStack.length;
            this.beginGroup();
            if (this.groupStack.length === depth) return false;
            this.groupStack[depth].isolated = true;
            return true;
        }

        endLayer () {
            const entry = this.groupStack[this.groupStack.length - 1];
            if (!entry || !entry.isolated) return null;
            this.groupStack.pop();
            const skin = entry.skin;
            const stillStaged = Boolean(skin) && skin._texture === entry.texture;
            if (entry.effectSource) this._releaseGroupBuffer(entry.effectSource);
            if (stillStaged) {
                this._unstageSurface(entry);
            }
            // Match endGroup: a layer nothing was drawn into has nothing to show.
            if (!stillStaged || (entry.bounds && !entry.bounds.length)) {
                this._releaseGroupBuffer(entry.buffer);
                return null;
            }
            return {buffer: entry.buffer, height: this.height, texture: entry.texture, width: this.width};
        }

        releaseLayer (layer) {
            if (layer && layer.buffer) this._releaseGroupBuffer(layer.buffer);
        }

        // ---- time sampling (motion blur, echo) ------------------------------------------------------------
        // Each sample of a time-sampling block is drawn into its own layer (beginLayer / endLayer). The layers
        // are added into an accumulation buffer with a weight, premultiplied, and the result is composited onto
        // the drawing surface once. The buffer is half float (RGBA16F) when the context can render to it, so
        // many small weights add up without 8-bit rounding; otherwise it is RGBA8.

        _accumulationFormat () {
            if (this.accumulationFormat) return this.accumulationFormat;
            let format = {name: 'RGBA8', internalFormat: gl.RGBA, type: gl.UNSIGNED_BYTE};
            if (isWebGL2 && gl.getExtension('EXT_color_buffer_float')) {
                format = {name: 'RGBA16F', internalFormat: gl.RGBA16F, type: gl.HALF_FLOAT};
            }
            this.accumulationFormat = format;
            return format;
        }

        _createAccumulationBuffer () {
            const create = ({internalFormat, name, type}) => {
                const buffer = this._createTarget(this.width, this.height, gl.NEAREST, internalFormat, type);
                if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
                    return {...buffer, format: name, height: this.height, width: this.width};
                }
                this._deleteBuffer(buffer);
                return null;
            };
            const preferred = this._accumulationFormat();
            let buffer = create(preferred);
            if (!buffer && preferred.name !== 'RGBA8') {
                this.accumulationFormat = {name: 'RGBA8', internalFormat: gl.RGBA, type: gl.UNSIGNED_BYTE};
                buffer = create(this.accumulationFormat);
            }
            return buffer;
        }

        // The accumulation in progress, or null outside one.
        _currentAccumulation () {
            return this.accumulationStack[this.accumulationStack.length - 1] || null;
        }

        // The precision the accumulation buffer actually uses: 'RGBA16F' or 'RGBA8'.
        getAccumulationPrecision () {
            return this._accumulationFormat().name;
        }

        beginAccumulation () {
            const skin = this._prepare(false, false);
            if (!skin) return false;
            const buffer = this._createAccumulationBuffer();
            if (!buffer) return false;
            this._clearTransparent(buffer.framebuffer);
            this._restoreGLState();
            this.accumulationStack.push({buffer, drawn: false, skin});
            return true;
        }

        /**
         * Add a layer to the innermost accumulation.
         * @param {object} layer A layer from endLayer (may be null when nothing was drawn).
         * @param {number} weight Factor applied to the layer's premultiplied colour.
         * @param {string} operation 'add' (sum), 'over' (on top of what was added), 'under' (behind it) or
         *     'max' (per-channel maximum).
         * @returns {boolean} Whether the layer was added.
         */
        accumulateLayer (layer, weight = 1, operation = 'add') {
            const entry = this._currentAccumulation();
            if (!entry || !layer || !layer.texture || layer.width !== this.width || layer.height !== this.height ||
                entry.buffer.width !== this.width || entry.buffer.height !== this.height) return false;
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.SCISSOR_TEST);
            gl.disable(gl.STENCIL_TEST);
            gl.colorMask(true, true, true, true);
            gl.enable(gl.BLEND);
            if (operation === 'max') {
                const minMax = isWebGL2 ? gl : gl.getExtension('EXT_blend_minmax');
                gl.blendEquation(minMax ? (minMax.MAX || minMax.MAX_EXT) : gl.FUNC_ADD);
                gl.blendFunc(gl.ONE, gl.ONE);
            } else {
                gl.blendEquation(gl.FUNC_ADD);
                if (operation === 'over') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                else if (operation === 'under') gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE);
                else gl.blendFunc(gl.ONE, gl.ONE);
            }
            this._render(this._internalProgram(SCALED_COPY_SHADER), entry.buffer.framebuffer,
                [{name: 'u_image', texture: layer.texture}], {u_scale: Math.max(0, Number(weight) || 0)}, []);
            this._restoreGLState();
            entry.drawn = true;
            return true;
        }

        // The innermost accumulation buffer ({framebuffer, texture, width, height, format}), or null outside one.
        // Time composers draw their result here.
        getAccumulationTarget () {
            const entry = this._currentAccumulation();
            if (!entry) return null;
            const {framebuffer, texture, width, height, format} = entry.buffer;
            return {framebuffer, texture, width, height, format};
        }

        // Mark the innermost accumulation as drawn: endAccumulation composites nothing until something was drawn.
        markAccumulationDrawn () {
            const entry = this._currentAccumulation();
            if (entry) entry.drawn = true;
        }

        // Composite the accumulated samples onto the drawing surface (premultiplied source-over) and free them.
        endAccumulation (options = {}) {
            const entry = this.accumulationStack.pop();
            if (!entry) return false;
            const skin = entry.skin;
            const valid = entry.drawn && this._prepare(false, false) === skin &&
                entry.buffer.width === this.width && entry.buffer.height === this.height;
            if (valid) {
                const opacity = normalizeOpacity(options.opacity);
                gl.enable(gl.BLEND);
                gl.blendEquation(gl.FUNC_ADD);
                gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                this._render(this._internalProgram(ACCUMULATION_RESOLVE_SHADER), getSurfaceFramebuffer(skin),
                    [{name: 'u_image', texture: entry.buffer.texture}], {u_opacity: opacity}, []);
                this._markSkinChanged(skin);
                this._restoreGLState();
            }
            this._deleteBuffer(entry.buffer);
            return valid;
        }

        clearAccumulationStack () {
            for (const entry of this.accumulationStack) {
                this._deleteBuffer(entry.buffer);
            }
            this.accumulationStack = [];
        }

        drawRenderPass (name, options = {}) {
            const entry = this.renderPasses.get(String(name || '').trim());
            if (!entry) return false;
            const skin = this._prepare(false, false);
            if (!skin || entry.width !== this.width || entry.height !== this.height) return false;
            const blendIndex = getBlendIndex(options.blendMode);
            const opacity = normalizeOpacity(options.opacity);
            this._render(this._program('groupOver'), this.framebuffers[0], [
                {name: 'u_base', texture: skin._texture},
                {name: 'u_effect', texture: entry.texture}
            ], {u_blend: blendIndex, u_opacity: opacity}, ['u_blend']);
            this._replaceSkin(skin, this.textures[0]);
            return true;
        }

        clearRenderPass (name) {
            const key = String(name || '').trim();
            const entry = this.renderPasses.get(key);
            if (!entry) return false;
            this._deleteBuffer(entry);
            this.renderPasses.delete(key);
            return true;
        }

        clearRenderPasses () {
            for (const entry of this.renderPasses.values()) {
                this._deleteBuffer(entry);
            }
            this.renderPasses.clear();
        }

        beginMatte () {
            const skin = this._prepare(false, false);
            if (!skin) return false;
            const source = this._createBufferTexture();
            this.matteStack.push({...this._stageSurface(skin, source), mask: null, source});
            return true;
        }

        beginMatteMask () {
            if (!this.matteStack.length) return false;
            const entry = this.matteStack[this.matteStack.length - 1];
            const {skin, source} = entry;
            if (!skin || skin._texture !== source.texture) return false;
            const mask = this._createBufferTexture();
            entry.mask = mask;
            this._drawInto(skin, mask);
            this._clearTransparent(mask.framebuffer);
            this._restoreGLState();
            return true;
        }

        endMatte (options = {}) {
            if (!this.matteStack.length) return false;
            const entry = this.matteStack.pop();
            const {mask, skin, source} = entry;
            const stillStaged = Boolean(mask && skin) && skin._texture === mask.texture;
            if (stillStaged) {
                this._unstageSurface(entry);
                if (this._prepare(false, false) === skin) {
                    const modes = ['alpha', 'luma', 'alpha inverted', 'luma inverted'];
                    const modeIndex = Math.max(0, modes.indexOf(String(options.mode || 'alpha').toLowerCase()));
                    this._render(this._program('matteOver'), this.framebuffers[0], [
                        {name: 'u_base', texture: entry.baselineTexture},
                        {name: 'u_source', texture: source.texture},
                        {name: 'u_matte', texture: mask.texture}
                    ], {u_mode: modeIndex}, ['u_mode']);
                    this._replaceSkin(skin, this.textures[0]);
                }
            } else if (skin && (skin._texture === source.texture || (mask && skin._texture === mask.texture))) {
                this._unstageSurface(entry);
            }
            this._deleteBuffer(source);
            if (mask) {
                this._deleteBuffer(mask);
            }
            return stillStaged;
        }

        _restoreTextureGetter (skin, hadOwnGetTexture, originalGetTexture) {
            if (hadOwnGetTexture) {
                skin.getTexture = originalGetTexture;
            } else {
                delete skin.getTexture;
            }
        }

        clearGroupStack () {
            for (let i = this.groupStack.length - 1; i >= 0; i--) {
                const entry = this.groupStack[i];
                const skin = entry.skin;
                if (skin && skin._texture === entry.texture) {
                    this._unstageSurface(entry);
                }
                this._deleteBuffer(entry);
                if (entry.effectSource) {
                    this._deleteBuffer(entry.effectSource);
                }
            }
            this.groupStack.length = 0;
            this._clearGroupBufferPool();
        }

        clearMatteStack () {
            for (let index = this.matteStack.length - 1; index >= 0; index--) {
                const entry = this.matteStack[index];
                const {mask, skin, source} = entry;
                if (skin && (skin._texture === source.texture || (mask && skin._texture === mask.texture))) {
                    this._unstageSurface(entry);
                }
                this._deleteBuffer(source);
                if (mask) {
                    this._deleteBuffer(mask);
                }
            }
            this.matteStack.length = 0;
        }

        _render (program, framebuffer, samplers, uniforms, integerUniforms, viewport = null) {
            // A work texture can still be bound on an otherwise-unused texture unit
            // from the previous pass. Some ANGLE backends treat that as a feedback
            // loop when the same texture becomes the next render target, so clear the
            // units before attaching the target framebuffer.
            for (let i = 0; i < 2; i++) {
                gl.activeTexture(gl.TEXTURE0 + i);
                gl.bindTexture(gl.TEXTURE_2D, null);
            }
            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
            if (viewport) gl.viewport(0, 0, viewport[0], viewport[1]);
            else gl.viewport(0, 0, this.width, this.height);
            gl.useProgram(program);
            const position = this._position(program);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
            gl.enableVertexAttribArray(position);
            gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
            for (let i = 0; i < samplers.length; i++) {
                gl.activeTexture(gl.TEXTURE0 + i);
                gl.bindTexture(gl.TEXTURE_2D, samplers[i].texture);
                gl.uniform1i(this._location(program, samplers[i].name), i);
            }
            if (this.fragCoordPrograms && this.fragCoordPrograms.has(program)) {
                gl.uniform2fv(this._location(program, FRAG_COORD_SCALE_UNIFORM), this.fragCoordScale);
            }
            for (const name in uniforms) {
                const value = uniforms[name];
                const location = this._location(program, name === 'u_lensSamples' ? 'u_lensSamples[0]' : name);
                if (integerUniforms.indexOf(name) !== -1) {
                    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
                        if (value.length === 2) gl.uniform2iv(location, value);
                        else if (value.length === 3) gl.uniform3iv(location, value);
                        else if (value.length === 4) gl.uniform4iv(location, value);
                    } else {
                        gl.uniform1i(location, value);
                    }
                } else if (Array.isArray(value) || ArrayBuffer.isView(value)) {
                    if (name === 'u_lensSamples') gl.uniform3fv(location, value);
                    else if (value.length === 2) gl.uniform2fv(location, value);
                    else if (value.length === 3) gl.uniform3fv(location, value);
                    else if (value.length === 4) gl.uniform4fv(location, value);
                } else {
                    gl.uniform1f(location, value);
                }
            }
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        // Sample the pen attachment directly, then exchange ownership with a work attachment.
        // This removes the full-resolution input copy without a VM yield or a CPU readback.
        _directSinglePass (program, uniforms, integerUniforms, blendMode) {
            const copyName = (this.programOverrides && this.programOverrides.copy) || 'copy';
            if (!this._canRenderDirectly(blendMode) || this.groupEffectScope === 'expanded' ||
                String(this.programSources[copyName]).trim() !== this.baseProgramSources.copy.trim()) return false;
            const skin = this._prepare(false);
            if (!skin) return true;
            const source = skin._texture;
            const output = this.textures[0];
            const group = this.groupStack.find(entry => entry.texture === source);
            const matte = this.matteStack.find(entry => entry.source.texture === source ||
                (entry.mask && entry.mask.texture === source));
            const filter = group || matte ? gl.LINEAR : gl.NEAREST;
            let bounds = null;
            if (group && group.bounds) {
                const padding = this._boundsPaddingFor(program, uniforms);
                if (padding !== null && !group.bounds.length) return true;
                if (padding !== null) {
                    bounds = [
                        Math.max(0, group.bounds[0] - padding),
                        Math.max(0, group.bounds[1] - padding),
                        Math.min(this.width, group.bounds[2] + padding),
                        Math.min(this.height, group.bounds[3] + padding)
                    ];
                }
            }
            gl.bindTexture(gl.TEXTURE_2D, source);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            try {
                if (Object.prototype.hasOwnProperty.call(uniforms, 'u_resolution')) {
                    uniforms.u_resolution = this.resolution;
                }
                if (bounds) {
                    this._clearTransparent(this.framebuffers[0]);
                    gl.enable(gl.SCISSOR_TEST);
                    gl.scissor(bounds[0], bounds[1], Math.max(0, bounds[2] - bounds[0]),
                        Math.max(0, bounds[3] - bounds[1]));
                }
                this._render(program, this.framebuffers[0], [{name: 'u_image', texture: source}],
                    uniforms, integerUniforms);
                if (bounds) gl.disable(gl.SCISSOR_TEST);
            } catch (error) {
                if (bounds) gl.disable(gl.SCISSOR_TEST);
                gl.bindTexture(gl.TEXTURE_2D, source);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
                throw error;
            }
            gl.bindTexture(gl.TEXTURE_2D, output);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
            const target = getSurfaceFramebuffer(skin);
            gl.bindFramebuffer(gl.FRAMEBUFFER, target);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, output, 0);
            gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffers[0]);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, source, 0);
            skin._texture = output;
            if (skin._framebuffer.attachments) skin._framebuffer.attachments[0] = output;
            this.textures[0] = source;
            if (group) {
                group.texture = output;
                group.buffer.texture = output;
            }
            if (matte) {
                const buffer = matte.source.texture === source ? matte.source : matte.mask;
                buffer.texture = output;
            }
            if (this.frameTransaction && this.frameTransaction.stagingTexture === source) {
                this.frameTransaction.stagingTexture = output;
            }
            this._markSkinChanged(skin);
            if (group) group.bounds = bounds;
            return true;
        }

        _singlePass (program, uniforms, integerUniforms, blendMode) {
            if (Object.prototype.hasOwnProperty.call(uniforms, 'u_mix') &&
                this._isNoOp(uniforms.u_mix, blendMode)) return;
            if (this._directSinglePass(program, uniforms, integerUniforms, blendMode)) return;
            const skin = this._prepare();
            if (!skin) return;
            if (Object.prototype.hasOwnProperty.call(uniforms, 'u_resolution')) {
                uniforms.u_resolution = this.resolution;
            }
            this._renderEffect(
                skin, program, [{name: 'u_image', texture: this.textures[0]}], uniforms, integerUniforms, blendMode
            );
        }

        // Reads a small premultiplied copy of the current effect input (the active group buffer, or the whole pen
        // layer outside a group). Pickers request this only while they are open, so playback never pays for the
        // GPU readback.
        captureEffectInput (maxWidth = 320, maxHeight = 320) {
            const skin = this._prepare(false, false);
            if (!skin) return null;
            const source = this._getGroupEffectSource(skin);
            const scale = Math.min(1, maxWidth / this.width, maxHeight / this.height);
            const width = Math.max(1, Math.round(this.width * scale));
            const height = Math.max(1, Math.round(this.height * scale));
            let target = this.captureTarget;
            if (!target || target.width !== width || target.height !== height) {
                if (target) {
                    this._deleteBuffer(target);
                }
                target = this.captureTarget = {...this._createTarget(width, height, gl.NEAREST), height, width};
            }
            const pixels = new Uint8Array(width * height * 4);
            try {
                this._render(this._internalProgram(CAPTURE_SHADER), target.framebuffer,
                    [{name: 'u_image', texture: source}], {u_step: [1 / width, 1 / height]}, [], [width, height]);
                gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            } finally {
                this._restoreGLState();
            }
            return {width, height, pixels};
        }

        customShader (name, uniforms, integerUniforms, blendMode) {
            const group = this.groupStack[this.groupStack.length - 1];
            const surface = this._drawSurface();
            if (group && group.skin === surface && group.texture === surface._texture &&
                // An empty group can start with a procedural shader (e.g. a generated sky).
                // There is no input coverage to preserve until that shader has drawn its output.
                (!group.bounds || group.bounds.length > 0) &&
                this.groupEffectScope !== 'expanded') {
                const skin = this._prepare();
                if (!skin) return;
                this._ensureSecondaryBuffer();
                if (Object.prototype.hasOwnProperty.call(uniforms, 'u_resolution')) {
                    uniforms.u_resolution = this.resolution;
                }
                // Keep the group's input alpha separate from user GLSL: an opaque shader must not
                // turn the transparent area of an Objects grouping into a full-screen rectangle.
                this._render(this._program(name), this.framebuffers[1], [
                    {name: 'u_image', texture: this.textures[0]}
                ], uniforms, integerUniforms || []);
                const target = getSurfaceFramebuffer(skin);
                this._render(this._internalProgram(GROUP_MASK_SHADER), target, [
                    {name: 'u_image', texture: this.textures[1]},
                    {name: 'u_mask', texture: this.textures[0]}
                ], {}, []);
                if (this._canRenderDirectly(blendMode)) {
                    this._markSkinChanged(skin);
                } else {
                    this.withProgramOverrides(null, () => this._render(this._program('copy'), this.framebuffers[1], [
                        {name: 'u_image', texture: skin._texture}
                    ], {}, []));
                    this._finish(skin, this.textures[1], blendMode);
                }
                return;
            }
            this._singlePass(this._program(name), uniforms, integerUniforms || [], blendMode);
        }
    }

    Object.assign(PenFXEngine.prototype, frameMethods);
    engineClasses.add(PenFXEngine);
    for (const extension of engineExtensions) applyExtension(PenFXEngine, extension);
    return PenFXEngine;
};

export {getRegisteredProgramNames, registerEngineExtension, registerEngineProgram};
export default createPenFXEngine;
