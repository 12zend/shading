import MovieSourceRenderer from 'scratch-render/src/MovieSourceRenderer';
import {
    createBuildingPrimitive,
    loadBuildingTexture,
    makeBuildingMaterial,
    projectPosition
} from 'scratch-render/src/model-runtime';
import {
    BITMAP_RESOLUTION
} from './movie-asset-manager-constants';
import {
    clamp,
    cloneCamera,
    cloneModelTransform,
    cloneScale,
    createDefaultCamera,
    getOriginalTarget
} from './movie-asset-manager-utils';
import {
    createDepthResource as makeDepthResource
} from './movie-depth-resource';

const MAX_BUILDING_PRIMITIVES = 512;

// The texture channels of a building material, and the Three.js property each one sets.
const MATERIAL_MAPS = {
    albedo: 'map',
    displacement: 'displacementMap',
    emission: 'emissiveMap',
    normal: 'normalMap',
    roughness: 'roughnessMap'
};
const MATERIAL_CHANNELS = Object.keys(MATERIAL_MAPS);
// Magenta marks a material that no block has given a color.
const DEFAULT_MATERIAL = {albedo: '#ff00ff', emission: '#000000', ior: 1.45, roughness: 1};

const MovieAssetManagerModelMethods = {
    getModelTransform (target, state = this.getTargetState(target)) {
        return {
            rotation: {...state.rotation},
            rotationOrder: state.rotationOrder,
            scale: cloneScale(state.scale),
            size: target.size,
            worldX: state.worldX,
            worldY: state.worldY,
            worldZ: state.worldZ
        };
    },

    // Switch a sprite from what it shows to its 3D scene. The scene itself stays; callers add to it or replace it.
    showModelScene (target) {
        const state = this.getTargetState(target);
        if (state.requestedMode !== 'model') state.renderVersion++;
        state.requestedMode = 'model';
        state.shownText = null;
        state.textQueue.length = 0;
        this.clearPendingVideoFrames(state);
        return state;
    },

    clearModelScene (target, render = true) {
        const state = this.showModelScene(target);
        state.modelScene = [];
        state.projectionKey = null;
        return render ? this.queueModelSceneRender(target) : true;
    },

    normalizeBuildingMaterialName (requestedName) {
        return String(requestedName || '').trim() || 'material';
    },

    /**
     * A material of the wall, floor and box blocks, created when a block names it first. For every channel of
     * MATERIAL_CHANNELS it holds `<channel>Texture`, the costume asset that texture comes from and the load in
     * progress.
     * @param {string} requestedName Name in the blocks.
     * @returns {object} The material's record.
     */
    getBuildingMaterialRecord (requestedName) {
        const name = this.normalizeBuildingMaterialName(requestedName);
        let record = this.buildingMaterials.get(name);
        if (!record) {
            record = {
                ...DEFAULT_MATERIAL,
                material: makeBuildingMaterial(),
                name,
                textureVersions: {}
            };
            for (const channel of MATERIAL_CHANNELS) {
                record.textureVersions[channel] = 0;
                this.setBuildingTexture(record, channel, null);
            }
            this.buildingMaterials.set(name, record);
        }
        return record;
    },

    // Give a channel a texture (or none) and make a load still in progress for it have no effect.
    setBuildingTexture (record, channel, texture, source = null) {
        record[`${channel}Texture`] = texture;
        record[`${channel}TextureSource`] = source;
        record[`${channel}TexturePending`] = null;
        record.textureVersions[channel]++;
    },

    syncBuildingMaterial (record) {
        const material = record.material;
        for (const channel of MATERIAL_CHANNELS) {
            const map = MATERIAL_MAPS[channel];
            const texture = record[`${channel}Texture`];
            if (material[map] === texture) continue;
            material[map] = texture;
            material.needsUpdate = true;
        }
        try {
            material.color.set(record.albedoTexture ? '#ffffff' : record.albedo);
        } catch (error) {
            material.color.set(DEFAULT_MATERIAL.albedo);
        }
        try {
            material.emissive.set(record.emissionTexture ? '#ffffff' : record.emission);
        } catch (error) {
            material.emissive.set(DEFAULT_MATERIAL.emission);
        }
        material.ior = record.ior;
        material.roughness = record.roughness;
    },

    rerenderBuildingScenes () {
        for (const target of this.runtime.targets || []) {
            const state = this.targetStates.get(target.id);
            if (!state || state.requestedMode !== 'model' ||
                !state.modelScene.some(item => item.sourceObject)) continue;
            this.runWithoutWaiting(this.queueModelSceneRender(target));
        }
    },

    clearBuildingMaterials () {
        for (const record of this.buildingMaterials.values()) {
            Object.assign(record, DEFAULT_MATERIAL);
            for (const channel of MATERIAL_CHANNELS) this.setBuildingTexture(record, channel, null);
            this.syncBuildingMaterial(record);
        }
        this.rerenderBuildingScenes();
    },

    // Forget the materials, textures and shapes of the walls, floors and boxes, for opening another project.
    disposeBuildings () {
        for (const record of this.buildingMaterials.values()) {
            for (const channel of MATERIAL_CHANNELS) record.textureVersions[channel]++;
            record.material.dispose();
        }
        for (const byUsage of this.buildingTextures.values()) {
            for (const {texture} of Object.values(byUsage)) {
                if (texture) texture.dispose();
            }
        }
        for (const primitive of this.buildingPrimitiveCache.values()) primitive.geometry.dispose();
        this.buildingMaterials.clear();
        this.buildingTextures.clear();
        this.buildingPrimitiveCache.clear();
    },

    addBuildingMaterial (requestedName) {
        this.getBuildingMaterialRecord(requestedName);
    },

    getBuildingPrimitive (type, args, material, materialName) {
        const key = JSON.stringify([
            materialName,
            type,
            args.X1,
            args.X2,
            args.Y1,
            args.Y2,
            args.Z1,
            args.Z2,
            args.U1,
            args.U2,
            args.V1,
            args.V2
        ]);
        const cached = this.buildingPrimitiveCache.get(key);
        if (cached) {
            this.buildingPrimitiveCache.delete(key);
            this.buildingPrimitiveCache.set(key, cached);
            return cached;
        }
        const primitive = createBuildingPrimitive(type, {
            x1: args.X1,
            x2: args.X2,
            y1: args.Y1,
            y2: args.Y2,
            z1: args.Z1,
            z2: args.Z2
        }, {
            u1: args.U1,
            u2: args.U2,
            v1: args.V1,
            v2: args.V2
        }, material);
        this.buildingPrimitiveCache.set(key, primitive);
        while (this.buildingPrimitiveCache.size > MAX_BUILDING_PRIMITIVES) {
            const [oldestKey, oldest] = this.buildingPrimitiveCache.entries().next().value;
            this.buildingPrimitiveCache.delete(oldestKey);
            // Frees the GPU copy; the material belongs to its record. Three.js uploads the geometry again if a scene
            // still shows it.
            oldest.geometry.dispose();
        }
        return primitive;
    },

    setBuildingMaterialColor (requestedName, channel, requestedColor) {
        const record = this.getBuildingMaterialRecord(requestedName);
        record[channel] = String(requestedColor || DEFAULT_MATERIAL[channel]);
        this.setBuildingTexture(record, channel, null);
        this.syncBuildingMaterial(record);
        this.rerenderBuildingScenes();
    },

    getCostumeByName (target, requestedCostume) {
        const original = getOriginalTarget(target);
        const costumes = original && typeof original.getCostumes === 'function' ? original.getCostumes() : [];
        if (!costumes.length) return null;
        if (typeof requestedCostume === 'number' || /^\s*\d+\s*$/.test(String(requestedCostume))) {
            return costumes[clamp(Number(requestedCostume) - 1, 0, costumes.length - 1)];
        }
        return costumes.find(costume => costume.name === String(requestedCostume)) || costumes[0];
    },

    getBuildingTexture (costume, channel) {
        const source = costume.asset;
        const usage = channel === 'albedo' || channel === 'emission' ? 'color' : 'data';
        let cachedByUsage = this.buildingTextures.get(source);
        if (!cachedByUsage) {
            cachedByUsage = {};
            this.buildingTextures.set(source, cachedByUsage);
        }
        let cached = cachedByUsage[usage];
        if (cached) return cached;
        cached = {promise: null, texture: null};
        cached.promise = Promise.resolve()
            .then(() => loadBuildingTexture(source.encodeDataURI(), usage === 'color'))
            .then(texture => {
                cached.texture = texture;
                return texture;
            }, error => {
                if (cachedByUsage[usage] === cached) delete cachedByUsage[usage];
                if (!Object.keys(cachedByUsage).length) this.buildingTextures.delete(source);
                throw error;
            });
        cachedByUsage[usage] = cached;
        return cached;
    },

    setBuildingMaterialTexture (requestedName, channel, requestedCostume, target) {
        const record = this.getBuildingMaterialRecord(requestedName);
        const costume = this.getCostumeByName(target, requestedCostume);
        if (!costume || !costume.asset || typeof costume.asset.encodeDataURI !== 'function') return;
        const source = costume.asset;
        if (record[`${channel}TextureSource`] === source) {
            if (record[`${channel}TexturePending`]) return record[`${channel}TexturePending`];
            return;
        }
        const cached = this.getBuildingTexture(costume, channel);
        const show = texture => {
            this.setBuildingTexture(record, channel, texture, source);
            this.syncBuildingMaterial(record);
            this.rerenderBuildingScenes();
        };
        if (cached.texture) {
            show(cached.texture);
            return;
        }
        // The previous texture stays until the new one has loaded.
        this.setBuildingTexture(record, channel, record[`${channel}Texture`], source);
        const version = record.textureVersions[channel];
        const isCurrent = () => record.textureVersions[channel] === version;
        const pending = cached.promise.then(texture => {
            if (isCurrent()) show(texture);
        }, error => {
            // The next block that asks for the texture tries again.
            if (isCurrent()) this.setBuildingTexture(record, channel, record[`${channel}Texture`]);
            throw error;
        });
        record[`${channel}TexturePending`] = pending;
        return pending;
    },

    renderBuildingPrimitive (type, args, target, render = true) {
        const record = this.getBuildingMaterialRecord(args.MATERIAL);
        const state = this.showModelScene(target);
        state.modelScene.push({
            sourceObject: this.getBuildingPrimitive(type, args, record.material, record.name),
            transform: this.getModelTransform(target, state)
        });
        return render ? this.queueModelSceneRender(target) : true;
    },

    renderModelToScene (target, requestedModel, render = true) {
        const model = this.getModelByName(target, requestedModel);
        if (!model) return render ? Promise.resolve() : false;
        const state = this.showModelScene(target);
        state.modelScene.push({
            assetId: model.assetId,
            transform: this.getModelTransform(target, state)
        });
        return render ? this.queueModelSceneRender(target) : true;
    },

    drawTarget (target) {
        if (!target) return;
        if (typeof this.drawSpriteDirect === 'function') {
            this.drawSpriteDirect(target);
            return;
        }
        const drawing = this.runtime.movieDrawing;
        if (drawing) drawing.drawTarget(target);
    },

    replaceModelScene (target, requestedModel) {
        const model = this.getModelByName(target, requestedModel);
        if (!model) return Promise.resolve();
        const state = this.showModelScene(target);
        state.modelScene = [{
            assetId: model.assetId,
            transform: this.getModelTransform(target, state)
        }];
        return this.queueModelSceneRender(target) || Promise.resolve();
    },

    setModelFrame (target, requestedFrame, render = true) {
        const state = this.getTargetState(target);
        const frame = Number(requestedFrame);
        state.modelFrame = Number.isFinite(frame) ? Math.max(1, frame) : 1;
        if (state.requestedMode !== 'model' || !state.modelScene.length) {
            return render ? Promise.resolve() : false;
        }
        return render ? this.queueModelSceneRender(target) || Promise.resolve() : true;
    },

    // Draw scene items (see describeModelSceneItem) and show the result on the sprite.
    renderModelSceneItems (target, items, camera, penOnly) {
        const state = this.getTargetState(target);
        const renderArguments = [items, camera, this.getStageSize(), BITMAP_RESOLUTION];
        if (Array.isArray(this.lights)) renderArguments.push(this.lights);
        const entry = this.runtime.renderer.renderMovieSource({
            kind: 'model',
            arguments: renderArguments,
            resolution: BITMAP_RESOLUTION,
            skinId: state.skinId
        });
        state.skinId = entry.skinId;
        // The render submission already uploaded the color target. Bind it without a second upload.
        this.applyBitmap(target, entry.bitmap, 'model', null, penOnly, entry.resolution, entry.skinId);
        state.sharedTextSkinId = null;
        this.publishModelZBuffer(target, camera);
    },

    getSceneItemModel (target, item) {
        return this.getModels(target).find(model => model.assetId === item.assetId) || null;
    },

    // What the renderer needs to draw an item of a sprite's 3D scene whose object has loaded.
    describeModelSceneItem (target, item, object) {
        const model = item.sourceObject ? null : this.getSceneItemModel(target, item);
        return {
            animationName: model ? model.activeMotion : '',
            frame: model ? this.getTargetState(target).modelFrame : 1,
            sourceObject: object,
            transform: cloneModelTransform(item.transform)
        };
    },

    /**
     * Draw a sprite's 3D scene: right away when all its models have loaded, otherwise once they have.
     * @param {Target} target The sprite.
     * @param {?object} requestedCamera The camera; null for the current one.
     * @param {boolean} preservePenOnly Whether a sprite that only shows through the pen layer stays that way.
     * @returns {?Promise} Resolves when a scene that was not ready is drawn. Scenes requested in the meantime share it.
     */
    queueModelSceneRender (target, requestedCamera = null, preservePenOnly = false) {
        const state = this.getTargetState(target);
        const camera = requestedCamera || cloneCamera(this.getAppliedCamera());
        const penOnly = preservePenOnly && state.penOnly;
        state.modelRenderCamera = camera;
        state.modelRenderVersion++;

        const readyObjects = state.modelScene.map(item => {
            if (item.sourceObject) return item.sourceObject;
            const record = this.getSceneItemModel(target, item) && this.modelObjects.get(item.assetId);
            return (record && record.object) || null;
        });
        if (readyObjects.length && readyObjects.every(Boolean) && state.requestedMode === 'model') {
            this.renderModelSceneItems(target, state.modelScene.map(
                (item, index) => this.describeModelSceneItem(target, item, readyObjects[index])
            ), camera, penOnly);
            // The scene is already installed. Do not wait for an older queued clear/render request here, or
            // consecutive render-model blocks would expose an empty pen frame between them.
            return;
        }
        if (state.modelRenderPromise) return state.modelRenderPromise;

        const renderPromise = Promise.resolve().then(async () => {
            while (this.targetStates.get(target.id) === state) {
                const version = state.modelRenderVersion;
                const scene = state.modelScene.slice();
                const objects = await Promise.all(scene.map(item => {
                    if (item.sourceObject) return item.sourceObject;
                    const model = this.getSceneItemModel(target, item);
                    return model ? this.getModelObject(model) : null;
                }));
                if (this.targetStates.get(target.id) !== state || state.requestedMode !== 'model') return;
                if (state.modelRenderVersion !== version) continue;
                this.renderModelSceneItems(target, scene.map((item, index) => (
                    objects[index] ? this.describeModelSceneItem(target, item, objects[index]) : null
                )).filter(Boolean), state.modelRenderCamera, penOnly);
                return;
            }
        });
        state.modelRenderPromise = renderPromise;
        const finish = () => {
            if (state.modelRenderPromise === renderPromise) state.modelRenderPromise = null;
        };
        renderPromise.then(finish, finish);
        return renderPromise;
    },

    nextDepthResourceGeneration () {
        this.depthResourceGeneration = (Number(this.depthResourceGeneration) || 0) + 1;
        return this.depthResourceGeneration;
    },

    createDepthResource (depthBuffer, target = null, options = {}) {
        const targetId = target && target.id ? target.id :
            (typeof target === 'string' ? target : options.targetId);
        return makeDepthResource(depthBuffer, {
            ...options,
            generation: this.nextDepthResourceGeneration(),
            targetId
        });
    },

    getDepthResource (target) {
        const targetId = target && target.id ? target.id : target;
        if (!targetId) return null;
        const state = this.targetStates.get(targetId);
        return state ? state.depthResource || null : null;
    },

    invalidateDepthResources (target = null) {
        if (target) {
            const targetId = target && target.id ? target.id : target;
            const state = this.targetStates.get(targetId);
            if (state) state.depthResource = null;
            return;
        }
        for (const state of this.targetStates.values()) state.depthResource = null;
    },

    publishModelZBuffer (target, camera = null) {
        const renderer = MovieSourceRenderer.forRenderer(this.runtime.renderer).model;
        if (!renderer || typeof renderer.getDepthBuffer !== 'function') return;
        const depthBuffer = renderer.getDepthBuffer();
        if (!depthBuffer) return;
        const published = this.createDepthResource(depthBuffer, target, {
            camera,
            ownerPass: {
                id: target && target.id,
                type: 'target'
            }
        });
        const state = target && this.targetStates.get(target.id);
        if (state) state.depthResource = published;
        return published;
    },

    publishFlatZBuffer (target, requestedCamera = null) {
        if (!target) return;
        const state = this.getTargetState(target);
        const camera = requestedCamera || this.getAppliedCamera() || createDefaultCamera();
        const depth = state.ignoreCamera ? state.worldZ : projectPosition({
            x: state.worldX,
            y: state.worldY,
            z: state.worldZ
        }, camera).depth;
        if (!Number.isFinite(depth) || depth <= 0) return;
        this.flatDepthVersion = (Number(this.flatDepthVersion) || 0) + 1;
        const published = this.createDepthResource({
            flatDepth: depth,
            version: this.flatDepthVersion
        }, target, {
            camera,
            ownerPass: {
                id: target.id,
                type: 'target'
            }
        });
        state.depthResource = published;
        return published;
    },

    async renderModelPreview (model, canvas, rotation = {x: -15, y: 30, z: 0}) {
        const object = await this.getModelObject(model);
        const renderer = MovieSourceRenderer.createPreview(canvas);
        renderer.render(object, {rotation, rotationOrder: 'XYZ'}, {
            position: {x: 0, y: 0, z: 0},
            rotation: {x: 0, y: 0, z: 0},
            rotationOrder: 'XYZ'
        }, model.activeMotion, 1);
        return renderer;
    }
};

export default MovieAssetManagerModelMethods;
