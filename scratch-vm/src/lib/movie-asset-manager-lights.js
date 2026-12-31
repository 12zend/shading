import Cast from '../util/cast';
import Color from '../util/color';
import {toNumber} from './movie-asset-manager-utils';

// Lights reach the 3D models drawn after them in the same frame. `lights` is null while there are none, which draws
// models in their own colors; otherwise it is an array that is replaced and never changed, so a draw keeps the lights
// it was made with by holding on to the array.

// A material reads every light from its uniforms, and GPUs limit how many of those there are.
const MAX_LIGHTS = 32;

const percent = (value, fallback) => toNumber(value, fallback) / 100;

const MovieAssetManagerLightMethods = {
    /**
     * Add a light for the models drawn from here on.
     * @param {object} light type ('ambient', 'directional', 'point' or 'spot'), color and intensity in %, and for all
     *     but ambient light position and shadow in %. Directional and spot lights point at `target`, point and spot
     *     lights reach as far as `radius` (0: any distance), and spot lights have the cone's `angle` in degrees and
     *     the `softness` of its edge in %.
     */
    addLight (light) {
        const lights = this.lights || [];
        if (lights.length >= MAX_LIGHTS) return;
        this.lights = lights.concat([{
            angle: toNumber(light.angle, 60),
            color: Color.rgbToHex(Cast.toRgbColorObject(light.color)),
            intensity: percent(light.intensity, 100),
            position: light.position,
            radius: toNumber(light.radius),
            shadow: percent(light.shadow, 0),
            softness: percent(light.softness, 0),
            target: light.target,
            type: light.type
        }]);
    },

    clearLights () {
        this.lights = null;
    },

    /**
     * Collect the draws of a scene. The lights placed in it light the whole scene, wherever they are placed, and
     * nothing after it.
     * @param {Function} collectDraws Runs the scene's blocks.
     * @returns {?Array<object>} The lights of the scene.
     */
    withSceneLights (collectDraws) {
        const outerLights = this.lights;
        this.lightSceneDepth++;
        try {
            collectDraws();
            return this.lights;
        } finally {
            this.lightSceneDepth--;
            // A scene in a scene is part of the same 3D space, so its lights belong to the outer one.
            if (!this.lightSceneDepth) this.lights = outerLights;
        }
    }
};

export default MovieAssetManagerLightMethods;
