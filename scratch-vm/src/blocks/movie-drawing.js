// Core drawing commands behind `objects_clear` and `objects_drawSprite`. All drawing belongs to scratch-render;
// inside a render frame both commands go through the Movie frame graph.
class MovieDrawingCommands {
    constructor (runtime) {
        this.runtime = runtime;
        runtime.movieDrawing = this;

        runtime.on('RUNTIME_DISPOSED', this.clear.bind(this));
    }

    getPrimitives () {
        return {};
    }

    clear () {
        const manager = this.runtime.movieAssetManager;
        if (manager && manager.enqueueFrameGraphDrawingOperation('clear')) return;
        if (manager) manager.beginFrameTransaction();
        this.clearSurface();
        if (manager) {
            manager.drawDefaultBackground();
            manager.invalidateDepthResources();
        }
    }

    clearSurface () {
        if (!this.runtime.renderer) return;
        this.runtime.renderer.clearMovieBuffer();
        this.runtime.requestRedraw();
    }

    drawSprite (target) {
        const manager = this.runtime.movieAssetManager;
        if (manager && manager.enqueueFrameGraphDrawingOperation('sprite', target)) return;
        this.drawTarget(target);
    }

    drawTarget (target) {
        if (!target || !this.runtime.renderer) return;
        this.runtime.renderer.drawMovieDrawable(target.drawableID);
        this.runtime.requestRedraw();
    }
}

module.exports = MovieDrawingCommands;
