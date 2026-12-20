import PaintViewSizeSync from '../../../src/lib/paint-view-size-sync';

class FakeResizeObserver {
    constructor (callback) {
        this.callback = callback;
        this.observed = new Set();
        FakeResizeObserver.last = this;
    }
    observe (element) {
        this.observed.add(element);
    }
    unobserve (element) {
        this.observed.delete(element);
    }
    disconnect () {
        this.observed.clear();
    }
    fire () {
        this.callback([]);
    }
}

const makePaper = () => {
    const sizes = new Map();
    const paper = {
        view: null,
        Size: class {
            constructor (width, height) {
                this.width = width;
                this.height = height;
            }
        },
        DomElement: {
            getSize: element => sizes.get(element)
        },
        setCanvas (element, width, height) {
            sizes.set(element, {width, height});
            if (!paper.view || paper.view.element !== element) {
                paper.view = {element, setViewSize: jest.fn()};
            }
        }
    };
    return paper;
};

describe('PaintViewSizeSync', () => {
    test('resizes the paper view when the canvas box changes without a window resize', () => {
        const paper = makePaper();
        const canvas = {};
        paper.setCanvas(canvas, 600, 400);
        const sync = new PaintViewSizeSync(() => paper, FakeResizeObserver);
        sync.update();
        const observer = FakeResizeObserver.last;
        expect(observer.observed.has(canvas)).toBe(true);

        // The toolbar loses a row, so the canvas grows taller.
        paper.setCanvas(canvas, 600.4, 452.6);
        observer.fire();
        expect(paper.view.setViewSize).toHaveBeenLastCalledWith(expect.objectContaining({width: 600, height: 453}));
    });

    test('keeps the last size while the editor is hidden', () => {
        const paper = makePaper();
        const canvas = {};
        paper.setCanvas(canvas, 0, 0);
        const sync = new PaintViewSizeSync(() => paper, FakeResizeObserver);
        sync.update();
        FakeResizeObserver.last.fire();
        expect(paper.view.setViewSize).not.toHaveBeenCalled();
    });

    test('follows a new canvas after the paint editor remounts and stops on dispose', () => {
        const paper = makePaper();
        const first = {};
        paper.setCanvas(first, 480, 360);
        const sync = new PaintViewSizeSync(() => paper, FakeResizeObserver);
        sync.update();
        const observer = FakeResizeObserver.last;

        const second = {};
        paper.setCanvas(second, 480, 360);
        sync.update();
        expect(observer.observed.has(first)).toBe(false);
        expect(observer.observed.has(second)).toBe(true);

        sync.dispose();
        expect(observer.observed.size).toBe(0);
    });

    test('does nothing without paper view or ResizeObserver support', () => {
        const paper = makePaper();
        expect(() => new PaintViewSizeSync(() => paper, FakeResizeObserver).update()).not.toThrow();
        expect(() => new PaintViewSizeSync(() => paper, null).update()).not.toThrow();
    });
});
