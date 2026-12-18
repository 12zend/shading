import compatBlocks from '../compiler/compat-blocks';

import {
    MOVIE_3D_BLOCKS,
    MOVIE_3D_REPORTER_BLOCKS,
    MOVIE_ASSET_BLOCKS
} from './project-format';

const MovieAssetManagerPrimitiveMethods = {
    installPrimitives () {
        const primitives = this.runtime._primitives;
        const stopAllSounds = primitives.sound_stopallsounds;
        primitives.sound_stopallsounds = (args, util) => {
            this.stopTimelineSounds();
            if (typeof stopAllSounds === 'function') return stopAllSounds(args, util);
        };

        const goToXYZ = (args, util) => this.setTargetPosition(
            util.target,
            args.X,
            args.Y,
            typeof args.Z === 'undefined' ? this.getTargetState(util.target).worldZ : args.Z
        );
        primitives.motion_gotoxy = goToXYZ;
        primitives.motion_gotoxyz = goToXYZ;
        primitives.motion_gotoxyz_nocamera = (args, util) => this.setTargetPositionWithoutCamera(
            util.target,
            args.X,
            args.Y,
            typeof args.Z === 'undefined' ? this.getTargetState(util.target).worldZ : args.Z
        );
        primitives.motion_changexby = (args, util) => this.changeTargetPosition(util.target, 'x', args.DX);
        primitives.motion_setx = (args, util) => this.setTargetAxis(util.target, 'x', args.X);
        primitives.motion_changeyby = (args, util) => this.changeTargetPosition(util.target, 'y', args.DY);
        primitives.motion_sety = (args, util) => this.setTargetAxis(util.target, 'y', args.Y);
        primitives.motion_changezby = (args, util) => this.changeTargetPosition(util.target, 'z', args.DZ);
        primitives.motion_setz = (args, util) => this.setTargetAxis(util.target, 'z', args.Z);
        primitives.motion_setrotation = (args, util) => this.setTargetRotation(
            util.target, args.X, args.Y, args.Z
        );
        primitives.motion_setscale = (args, util) => this.setTargetScale(
            util.target, args.X, args.Y, args.Z
        );
        primitives.motion_changerotationby = (args, util) => this.changeTargetRotation(
            util.target, args.X, args.Y, args.Z
        );
        primitives.motion_setrotationorder = (args, util) => this.setTargetRotationOrder(util.target, args.ORDER);
        primitives.motion_setcamerato = args => this.setCameraPosition(args.X, args.Y, args.Z);
        primitives.motion_setcamerax = args => this.setCameraAxis('x', args.X);
        primitives.motion_changecameraxby = args => this.changeCameraAxis('x', args.X);
        primitives.motion_setcameray = args => this.setCameraAxis('y', args.Y);
        primitives.motion_changecamerayby = args => this.changeCameraAxis('y', args.Y);
        primitives.motion_setcameraz = args => this.setCameraAxis('z', args.Z);
        primitives.motion_changecamerazby = args => this.changeCameraAxis('z', args.X);
        primitives.motion_setcamerarotation = args => this.setCameraRotation(args.X, args.Y, args.Z);
        primitives.motion_changecamerarotationby = args => this.changeCameraRotation(args.X, args.Y, args.Z);
        primitives.motion_setcamerarotationorder = args => this.setCameraRotationOrder(args.ORDER);
        primitives.motion_lookat = args => this.lookAt(args);
        primitives.motion_setfov = args => this.setFOV(args.FOV);
        primitives.motion_setcameraenabled = args => this.setCameraEnabled(args.STATE);

        primitives.motion_zposition = (args, util) => this.getTargetState(util.target).worldZ;
        primitives.motion_rotationx = (args, util) => this.getTargetState(util.target).rotation.x;
        primitives.motion_rotationy = (args, util) => this.getTargetState(util.target).rotation.y;
        primitives.motion_rotationz = (args, util) => this.getTargetState(util.target).rotation.z;
        primitives.motion_rotationorder = (args, util) => this.getTargetState(util.target).rotationOrder;
        primitives.motion_camerax = () => this.camera.position.x;
        primitives.motion_cameray = () => this.camera.position.y;
        primitives.motion_cameraz = () => this.camera.position.z;
        primitives.motion_camerarotationx = () => this.camera.rotation.x;
        primitives.motion_camerarotationy = () => this.camera.rotation.y;
        primitives.motion_camerarotationz = () => this.camera.rotation.z;
        primitives.motion_camerarotationorder = () => this.camera.rotationOrder;
        primitives.motion_fov = () => this.camera.fov;
        primitives.motion_focallength = () => this.camera.focalLength;

        for (const opcode of MOVIE_ASSET_BLOCKS.concat(MOVIE_3D_BLOCKS)) {
            if (!compatBlocks.stacked.includes(opcode)) compatBlocks.stacked.push(opcode);
        }
        for (const opcode of MOVIE_3D_REPORTER_BLOCKS) {
            if (!compatBlocks.inputs.includes(opcode)) compatBlocks.inputs.push(opcode);
        }
    },

    runWithoutWaiting (promise) {
        if (!promise || typeof promise.then !== 'function') return;
        const initializePromises = this.timeline && this.timeline.initializing &&
            this.timeline.initializePromises instanceof Set ? this.timeline.initializePromises : null;
        if (initializePromises) initializePromises.add(promise);
        const finish = () => {
            if (initializePromises) initializePromises.delete(promise);
        };
        promise.then(finish, error => {
            finish();
            this.emit('renderError', error);
        });
    },

    hasActiveRenderFrameThreads () {
        const renderFrameThreads = this.timeline && this.timeline.renderFrameThreads;
        const runtimeThreads = this.runtime && this.runtime.threads;
        if (!Array.isArray(renderFrameThreads) || !Array.isArray(runtimeThreads)) return false;
        return renderFrameThreads.some(thread => runtimeThreads.indexOf(thread) !== -1);
    },

    hasActiveInitializeThreads () {
        const initializeThreads = this.timeline && this.timeline.initializeThreads;
        const runtimeThreads = this.runtime && this.runtime.threads;
        if (!Array.isArray(initializeThreads) || !Array.isArray(runtimeThreads)) return false;
        return initializeThreads.some(thread => runtimeThreads.indexOf(thread) !== -1);
    },

    hasPendingVisualRenders () {
        if (this.frameGraphRenderPromise ||
            (this.frameGraphRenderer && this.frameGraphRenderer.pendingRender)) return true;
        for (const state of this.targetStates.values()) {
            if (state.objectDrawPromise || state.objectDrawQueue.length > 0) return true;
            if (state.requestedMode === 'model' && state.modelRenderPromise) return true;
            if (state.requestedMode === 'text' && (state.textRenderPromise || state.textQueue.length > 0)) return true;
            if (
                state.requestedMode === 'video' &&
                (state.videoRenderPromise || state.pendingVideoFrame ||
                    (Array.isArray(state.videoFrameQueue) && state.videoFrameQueue.length > 0))
            ) return true;
        }
        return false;
    }
};

export default MovieAssetManagerPrimitiveMethods;
