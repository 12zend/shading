/**
 * Keeps paper.js's view size equal to the paint canvas's CSS size.
 *
 * paper.js only re-reads the canvas size on a window resize. The paint editor's toolbar wraps into more or
 * fewer rows as the tool changes (the brush, for example, adds size and smoothing fields), which grows or
 * shrinks the canvas without one. The drawing buffer then stays at the old size and is stretched to the new
 * one, so strokes land away from the pointer. This observes the canvas element itself and resizes the view
 * whenever its box changes.
 */
class PaintViewSizeSync {
    /**
     * @param {function(): object} getPaper Returns the paper.js scope the paint editor draws with.
     * @param {?Function} [ResizeObserverImpl] ResizeObserver constructor, for tests.
     */
    constructor (getPaper, ResizeObserverImpl = (typeof ResizeObserver === 'undefined' ? null : ResizeObserver)) {
        this.getPaper = getPaper;
        this.element = null;
        this.observer = ResizeObserverImpl ? new ResizeObserverImpl(() => this.sync()) : null;
    }

    /** Follow the canvas the paint editor currently draws on; call after every render of the editor. */
    update () {
        if (!this.observer) return;
        const view = this.getPaper().view;
        const element = view ? view.element : null;
        if (element === this.element) return;
        if (this.element) this.observer.unobserve(this.element);
        this.element = element;
        if (element) this.observer.observe(element);
    }

    /** Set the view size to the canvas's CSS size, rounded like paint editor's own recalibrateSize. */
    sync () {
        const paper = this.getPaper();
        const view = paper.view;
        if (!view || view.element !== this.element) return;
        const size = paper.DomElement.getSize(view.element);
        const width = Math.round(size.width);
        const height = Math.round(size.height);
        // A hidden tab measures 0 x 0; keep the last real size until it is shown again.
        if (width <= 0 || height <= 0) return;
        view.setViewSize(new paper.Size(width, height));
    }

    dispose () {
        if (this.observer) this.observer.disconnect();
        this.element = null;
    }
}

export default PaintViewSizeSync;
