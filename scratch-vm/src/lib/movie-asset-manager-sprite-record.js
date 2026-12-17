// Sprite blocks take effect while a frame is recorded, but the frame draws later, from the frame graph. So what a
// script changes on a sprite is recorded too, and every draw keeps the values that applied when its block ran:
// "go to A, draw, go to B, draw" draws at A and at B.

const POSITION = ['ignoreCamera', 'worldX', 'worldY', 'worldZ'];
const ROTATION = ['direction', 'rotation'];
const SKIN = ['mode', 'skinId'];
// What a 3D scene item keeps of the sprite.
const MODEL_TRANSFORM = ['rotation', 'rotationOrder', 'scale', 'size', 'worldX', 'worldY', 'worldZ'];
// Kept on the sprite itself. The skin belongs to its drawable, and the rest to the manager's state of the sprite.
const ON_TARGET = ['direction', 'effects', 'size'];

const pickDefined = (source, keys) => {
    const result = {};
    for (const key of keys) {
        if (typeof source[key] !== 'undefined') result[key] = source[key];
    }
    return result;
};

const MovieAssetManagerSpriteRecordMethods = {
    /**
     * Change a sprite for a block, and note the change in the frame being recorded.
     * @param {object} target The sprite.
     * @param {Array<string>} keys The values the change sets. See readSprite.
     * @param {Function} change Makes the change.
     * @returns {*} What `change` returns.
     */
    recordSpriteChange (target, keys, change) {
        const record = this.getSpriteRecord(target);
        if (!record) return change();
        const before = this.readSprite(target, keys);
        const result = change();
        // Draws recorded earlier in this frame share `before`, so this change does not reach back to them.
        for (const key of keys) {
            if (!(key in record.before)) record.before[key] = before[key];
        }
        this.setRecordedValues(target, this.readSprite(target, keys));
        return result;
    },

    setRecordedValues (target, values) {
        const state = this.getTargetState(target);
        // Draws keep the record they got, so it is replaced, not changed.
        state.spriteRecord = {...state.spriteRecord, values: {...state.spriteRecord.values, ...values}};
    },

    // Note that the frame itself decides what a sprite shows from here on: a 3D scene, or something still loading.
    forgetSpriteSkin (target) {
        if (this.getSpriteRecord(target)) this.setRecordedValues(target, {mode: void 0, skinId: void 0});
    },

    /**
     * @param {?object} target A sprite.
     * @returns {?object} What scripts changed on it in the frame being recorded: `values` up to now, and in `before`
     * what those values were at first. Other values are not listed, because an earlier draw block of the frame may
     * still change them. Null while no frame is recorded.
     */
    getSpriteRecord (target) {
        if (!target || !this.isCollectingFrameGraph()) return null;
        const state = this.getTargetState(target);
        const {frameId} = this.frameGraphRenderer.currentFrame;
        if (!state.spriteRecord || state.spriteRecord.frameId !== frameId) {
            state.spriteRecord = {before: {}, frameId, values: {}};
        }
        return state.spriteRecord;
    },

    readSprite (target, keys) {
        const state = this.getTargetState(target);
        const values = {};
        for (const key of keys) {
            let value = (ON_TARGET.includes(key) ? target : state)[key];
            if (key === 'skinId') {
                const skin = this.getDrawableSkin(target);
                value = skin ? skin.id : void 0;
            }
            values[key] = value && typeof value === 'object' ? {...value} : value;
        }
        return values;
    },

    writeSprite (target, values) {
        const renderer = this.runtime.renderer;
        const state = this.getTargetState(target);
        for (const key of Object.keys(values)) {
            const value = values[key];
            if (typeof value === 'undefined') continue;
            if (key === 'skinId') {
                // A text that has left the cache since has no skin any more.
                if (renderer._allSkins[value]) renderer.updateDrawableSkinId(target.drawableID, value);
            } else if (key === 'effects') {
                for (const name of Object.keys(value)) {
                    if (target.effects[name] === value[name]) continue;
                    target.effects[name] = value[name];
                    renderer.updateDrawableEffect(target.drawableID, name, value[name]);
                }
            } else {
                (ON_TARGET.includes(key) ? target : state)[key] = value;
            }
        }
        state.projectionKey = null;
    },

    getDrawableSkin (target) {
        const drawables = this.runtime.renderer && this.runtime.renderer._allDrawables;
        const drawable = drawables && drawables[target.drawableID];
        return (drawable && drawable.skin) || null;
    },

    // The position, rotation and size of a 3D scene item whose block ran when `record` applied.
    getRecordedModelTransform (target, record) {
        return {
            ...this.getModelTransform(target),
            ...(record && pickDefined({...record.before, ...record.values}, MODEL_TRANSFORM))
        };
    },

    /**
     * Draw a sprite as it was when its draw block ran.
     * @param {object} target The sprite.
     * @param {?object} record What getSpriteRecord returned then.
     * @param {?object} camera The camera it is seen through.
     */
    drawRecordedSprite (target, record, camera) {
        const values = record ? {...record.before, ...record.values} : {};
        const keys = Object.keys(values);
        const current = this.readSprite(target, keys);
        if (keys.length) this.writeSprite(target, values);
        this.applyProjection(target, camera);
        try {
            this.drawTarget(target);
        } finally {
            if (keys.length) {
                this.writeSprite(target, current);
                this.applyProjection(target, camera);
            }
        }
    }
};

export {
    MovieAssetManagerSpriteRecordMethods as default,
    POSITION,
    ROTATION,
    SKIN
};
