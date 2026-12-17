import {
    RENDERING_DEFAULT_FRAME_RATE
} from './movie-asset-manager-constants';
import {
    clamp,
    toNumber
} from './movie-asset-manager-utils';

// Sounds of the timeline: the sound blocks, the sounds playing in the preview and the audio of Objects videos.
// While an export renders nothing is played; blocks record events that movie-asset-manager-render-export.js mixes.

const getTargetSoundSettings = target => ({
    pan: clamp(toNumber(target.soundEffects && target.soundEffects.pan), -100, 100),
    speed: Math.pow(2, toNumber(target.soundEffects && target.soundEffects.pitch) / 120),
    volume: clamp(toNumber(target.volume, 100), 0, 100)
});

const disconnectNodes = nodes => nodes.forEach(node => {
    if (typeof node.disconnect === 'function') node.disconnect();
});

const getBlockId = util => (
    util && util.thread && typeof util.thread.peekStack === 'function' ? util.thread.peekStack() : null
);

// Scrubbing a paused timeline evaluates render-frame scripts to refresh the stage. That preview stays silent, while a
// sound block clicked directly is heard.
const isRenderFrameScript = util => {
    const thread = util.thread;
    const blocks = thread && (thread.blockContainer || util.target.blocks);
    const topBlock = blocks && typeof blocks.getBlock === 'function' ? blocks.getBlock(thread.topBlock) : null;
    return Boolean(topBlock && topBlock.opcode === 'event_renderframe');
};

const MovieAssetManagerSoundMethods = {
    getRenderFrameSounds () {
        const selections = [];
        const seen = new Set();
        for (const target of this.runtime.targets) {
            if (!target || !target.isOriginal || !target.blocks || !target.sprite) continue;
            const scriptIds = typeof target.blocks.getScripts === 'function' ? target.blocks.getScripts() : [];
            for (const scriptId of scriptIds) {
                const block = typeof target.blocks.getBlock === 'function' ? target.blocks.getBlock(scriptId) : null;
                if (!block || block.opcode !== 'event_renderframe') continue;
                const field = block.fields && block.fields.SOUND_MENU;
                const soundName = Array.isArray(field) ? field[0] :
                    (field && typeof field === 'object' ? field.value : field);
                const sound = this.getRenderingSound(target, soundName);
                if (!sound || !sound.soundId) continue;
                const key = `${target.id}:${sound.soundId}`;
                if (seen.has(key)) continue;
                seen.add(key);
                selections.push({sound, target});
            }
        }
        return selections;
    },

    // A sound of a target by name.
    getRenderingSound (target, requestedSound) {
        const name = String(requestedSound || '');
        if (!name) return null;
        const sounds = target && target.sprite && target.sprite.sounds;
        return Array.isArray(sounds) ? sounds.find(sound => sound && sound.name === name) || null : null;
    },

    playSoundAtFrame (args, util) {
        // An export records without playing: only `recording` is set while it renders.
        if (!this.timeline.playing && !this.timeline.recording) return;
        if (!util || !util.target) return;
        if (util.thread && util.thread.objectSuppressSound) return;
        const requestedFrame = Math.max(0, Math.round(toNumber(args && args.FRAME)));
        const currentFrame = this.timeline.recording ?
            this.timeline.renderFrameIndex :
            Math.round(this.timeline.currentTime * this.timeline.framerate);
        if (currentFrame !== requestedFrame) return;

        const {target} = util;
        const sound = this.getRenderingSound(target, args && args.SOUND_MENU);
        if (!sound) return;
        const key = `${target.id}:${getBlockId(util) || sound.name}:${requestedFrame}`;
        if (this.playedTimelineSoundBlocks.has(key)) return;
        this.playedTimelineSoundBlocks.add(key);

        if (this.timeline.recording) {
            this.recordTargetSound(target, sound, {dedupeKey: key});
            return;
        }
        const playSound = this.runtime._primitives.sound_play;
        if (typeof playSound === 'function') playSound({SOUND_MENU: sound.name}, util);
    },

    playSoundAtTime (args, util) {
        if (!util || !util.target) return;
        // A motion blur or echo plays sound only while its reference sample is evaluated.
        if (util.thread && util.thread.objectSuppressSound) return;
        // Projects saved before the ranged sound block used TIME as an offset into the source audio.
        if (!Object.prototype.hasOwnProperty.call(args || {}, 'T1') &&
            !Object.prototype.hasOwnProperty.call(args || {}, 'T2')) {
            this.playLegacySoundAtTime(args, util);
            return;
        }
        this.playRangedSound(args, util);
    },

    playLegacySoundAtTime (args, util) {
        const {target} = util;
        if (!this.timeline.playing && !this.timeline.recording && isRenderFrameScript(util)) return;

        const sound = this.getRenderingSound(target, args && args.SOUND_MENU);
        if (!sound) return;
        const offset = Math.max(0, toNumber(args && args.TIME));
        const key = `${target.id}:${getBlockId(util) || `${sound.name}:${offset}`}`;

        // A render-frame script runs again on every frame. Let each block start once per playback or export, so the
        // sound continues in real time instead of being restarted on every frame.
        if (this.timeline.playing || this.timeline.recording) {
            if (this.playedTimelineSoundBlocks.has(key)) return;
            this.playedTimelineSoundBlocks.add(key);
        }
        if (this.timeline.recording) {
            this.recordTargetSound(target, sound, {dedupeKey: key, offset});
            return;
        }
        this.startSound(target, sound, {...getTargetSoundSettings(target), offset});
    },

    // Record a sound that starts on the exported frame and plays to its end with the target's sound effects.
    recordTargetSound (target, sound, event) {
        this.renderingSoundEvents.push({
            ...event,
            frame: this.timeline.renderFrameIndex,
            pan: toNumber(target.soundEffects && target.soundEffects.pan),
            pitch: toNumber(target.soundEffects && target.soundEffects.pitch),
            sound,
            target,
            volume: clamp(toNumber(target.volume, 100), 0, 100)
        });
    },

    getTimelineSoundBlockKey (target, sound, util) {
        return `${target.id}:${getBlockId(util) || sound.name}`;
    },

    getRangedSoundConfiguration (args) {
        const start = Math.max(0, toNumber(args && args.T1));
        const requestedEnd = Number(args && args.T2);
        const end = Number.isFinite(requestedEnd) ? Math.max(start, requestedEnd) : Number.POSITIVE_INFINITY;
        const requestedSpeed = Number(args && args.SPEED);
        return {
            end,
            speed: Number.isFinite(requestedSpeed) && requestedSpeed > 0 ? requestedSpeed : 1,
            start,
            volume: clamp(toNumber(args && args.VOLUME, 100), 0, 100)
        };
    },

    playRangedSound (args, util) {
        const target = util.target;
        const sound = this.getRenderingSound(target, args && args.SOUND_MENU);
        if (!sound) return;
        const configuration = this.getRangedSoundConfiguration(args);
        const key = this.getTimelineSoundBlockKey(target, sound, util);

        if (!this.timeline.playing && !this.timeline.recording) {
            if (isRenderFrameScript(util)) return;
            this.startSound(target, sound, {
                duration: configuration.end - configuration.start,
                offset: 0,
                speed: configuration.speed,
                volume: configuration.volume
            });
            return;
        }

        const currentTime = toNumber(this.timeline.currentTime);
        const active = currentTime >= configuration.start && currentTime < configuration.end;
        if (!active) {
            this.stopTimelineSoundPlayback(key);
            return;
        }

        const offset = Math.max(0, (currentTime - configuration.start) * configuration.speed);
        const remaining = configuration.end - currentTime;
        if (this.timeline.recording) {
            const frameDuration = 1 / Math.max(1, toNumber(this.timeline.framerate, RENDERING_DEFAULT_FRAME_RATE));
            this.renderingSoundEvents.push({
                dedupeKey: `${key}:${this.timeline.renderFrameIndex}`,
                duration: Math.min(frameDuration, remaining),
                frame: this.timeline.renderFrameIndex,
                offset,
                pan: 0,
                playbackRate: configuration.speed,
                sound,
                target,
                volume: configuration.volume
            });
            this.stopTimelineSoundPlayback(key);
            return;
        }

        this.timelineSoundPlaybacksSeen.add(key);
        let playback = this.timelineSoundPlaybacks.get(key);
        if (playback && playback.soundId !== sound.soundId) {
            this.stopSound(playback);
            playback = null;
        }
        if (!playback) {
            playback = this.startSound(target, sound, {
                duration: remaining,
                key,
                offset,
                speed: configuration.speed,
                volume: configuration.volume
            });
        }
        if (!playback) return;
        playback.source.playbackRate.value = configuration.speed;
        playback.gain.gain.value = configuration.volume / 100;
    },

    /**
     * Play a sound of a target through the project's audio engine.
     * @param {object} target target whose sound bank holds the sound.
     * @param {object} sound sound to play.
     * @param {object} options how to play it.
     * @param {number} options.offset seconds into the sound to start from.
     * @param {number} options.speed playback rate.
     * @param {number} options.volume percent.
     * @param {number} [options.pan] -100 to 100.
     * @param {number} [options.duration] seconds to play; left out to play to the end.
     * @param {string} [options.key] identifies a ranged sound, which is updated and stopped by this key.
     * @returns {?object} the playback, or null when the sound cannot be played from there.
     */
    startSound (target, sound, {offset, speed, volume, pan = 0, duration = Infinity, key}) {
        const audioEngine = this.runtime.audioEngine;
        const context = audioEngine && audioEngine.audioContext;
        const soundBank = target && target.sprite && target.sprite.soundBank;
        const player = soundBank && typeof soundBank.getSoundPlayer === 'function' ?
            soundBank.getSoundPlayer(sound.soundId) : null;
        const buffer = player && player.buffer;
        if (!context || typeof context.createBufferSource !== 'function' || !buffer) return null;
        if (Number.isFinite(buffer.duration) && offset >= buffer.duration) return null;

        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = speed;
        const nodes = [source];
        if (pan && typeof context.createStereoPanner === 'function') {
            const panner = context.createStereoPanner();
            panner.pan.value = pan / 100;
            nodes.push(panner);
        }
        const gain = context.createGain();
        gain.gain.value = volume / 100;
        nodes.push(gain);
        nodes.forEach((node, index) => node.connect(nodes[index + 1] || audioEngine.getInputNode()));

        const playback = {gain, key, nodes, soundId: sound.soundId, source};
        source.onended = () => {
            this.timelineSoundSources.delete(playback);
            if (this.timelineSoundPlaybacks.get(key) === playback) this.timelineSoundPlaybacks.delete(key);
            disconnectNodes(nodes);
        };
        this.timelineSoundSources.add(playback);
        if (key) this.timelineSoundPlaybacks.set(key, playback);
        if (Number.isFinite(duration)) source.start(0, offset, duration * speed);
        else source.start(0, offset);
        return playback;
    },

    stopSound (playback) {
        playback.source.onended = null;
        try {
            playback.source.stop(0);
        } catch (error) {
            // The source may already have ended.
        }
        disconnectNodes(playback.nodes);
        this.timelineSoundSources.delete(playback);
        if (this.timelineSoundPlaybacks.get(playback.key) === playback) {
            this.timelineSoundPlaybacks.delete(playback.key);
        }
    },

    stopTimelineSoundPlayback (key) {
        const playback = this.timelineSoundPlaybacks.get(key);
        if (playback) this.stopSound(playback);
    },

    // Play the sounds selected in the legacy `render frame` hats from a time of the timeline.
    playTimelineSounds (seconds) {
        if (this.timeline.recording) return;
        for (const {sound, target} of this.getRenderFrameSounds()) {
            const settings = getTargetSoundSettings(target);
            this.startSound(target, sound, {
                ...settings,
                offset: Math.max(0, toNumber(seconds) * settings.speed)
            });
        }
    },

    stopTimelineSounds () {
        for (const playback of this.timelineSoundSources) this.stopSound(playback);
        this.timelineSoundPlaybacksSeen.clear();
        this.stopAllObjectVideoAudio();
    },

    // Ranged sounds play while their block runs: those a frame did not reach are stopped at its end.
    beginTimelineSoundFrame () {
        this.timelineSoundPlaybacksSeen.clear();
    },

    finishTimelineSoundFrame () {
        for (const [key, playback] of this.timelineSoundPlaybacks) {
            if (!this.timelineSoundPlaybacksSeen.has(key)) this.stopSound(playback);
        }
    },

    beginObjectVideoAudioFrame () {
        this.objectVideoAudioSeen.clear();
    },

    finishObjectVideoAudioFrame () {
        for (const [key, playback] of this.objectVideoAudio) {
            if (!this.objectVideoAudioSeen.has(key)) this.stopObjectVideoAudioEntry(key, playback);
        }
    },

    stopObjectVideoAudioEntry (key, playback) {
        if (!playback) return;
        playback.version = (Number(playback.version) || 0) + 1;
        const element = playback.element;
        if (element) {
            if (typeof element.pause === 'function') element.pause();
            if (typeof element.removeAttribute === 'function') element.removeAttribute('src');
            if (typeof element.load === 'function') element.load();
        }
        if (this.objectVideoAudio.get(key) === playback) {
            this.objectVideoAudio.delete(key);
        }
    },

    stopObjectVideoAudio (target, configuration) {
        if (!target) return;
        // Draws of a motion blur or echo's other samples leave the audio to the reference sample.
        if (configuration && configuration.suppressAudio) return;
        const key = this.getObjectVideoPlaybackKey(target, configuration);
        this.stopObjectVideoAudioEntry(key, this.objectVideoAudio.get(key));
    },

    stopAllObjectVideoAudio () {
        if (!(this.objectVideoAudio instanceof Map)) {
            this.objectVideoAudio = new Map();
            return;
        }
        for (const [key, playback] of this.objectVideoAudio) {
            this.stopObjectVideoAudioEntry(key, playback);
        }
        this.objectVideoAudioSeen.clear();
    }
};

export default MovieAssetManagerSoundMethods;
