import EventEmitter from 'events';
import React from 'react';
import {shallow} from 'enzyme';
import VM from 'scratch-vm';

import SettingsPanel from '../../../src/components/timeline/settings-panel';
import ShortcutsPanel from '../../../src/components/timeline/shortcuts-panel';
import {Timeline} from '../../../src/components/timeline/timeline';

// Shallow rendering leaves the panels closed; open the settings to see their fields.
const settingsPanel = component => component.find(SettingsPanel).dive();

describe('Timeline keyboard controls', () => {
    let component;
    let instance;
    let manager;
    const body = {};

    const makeEvent = overrides => Object.assign({
        altKey: false,
        code: '',
        ctrlKey: false,
        key: '',
        keyCode: 0,
        metaKey: false,
        preventDefault: jest.fn(),
        repeat: false,
        shiftKey: false,
        target: body
    }, overrides);

    beforeAll(() => {
        global.document = {body};
    });

    afterAll(() => {
        delete global.document;
    });

    beforeEach(() => {
        component = shallow(
            <Timeline
                customStageSize={{height: 360, width: 480}}
                framerate={30}
                vm={Object.create(VM.prototype)}
            />,
            {disableLifecycleMethods: true}
        );
        instance = component.instance();
        manager = {
            addTimelineKeyframe: jest.fn(),
            pauseTimeline: jest.fn(),
            playTimeline: jest.fn(),
            removeTimelineKeyframe: jest.fn(),
            renderAndExportTimeline: jest.fn(() => Promise.resolve()),
            seekTimeline: jest.fn(),
            updateTimelineSettings: jest.fn()
        };
        instance.manager = manager;
    });

    test('space toggles playback while the timeline is focused', () => {
        const scrubber = {tagName: 'DIV'};
        instance.timelineElement = {contains: target => target === scrubber};
        instance.scrubberElement = scrubber;
        const event = makeEvent({key: ' ', code: 'Space', target: scrubber});

        instance.handleKeyDown(event);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(manager.playTimeline).toHaveBeenCalled();
    });

    test('provides a timeline header space for add-on controls', () => {
        expect(component.find('[data-movie-timeline-addons]')).toHaveLength(1);
    });

    test('keeps playback controls in the header above the timeline track', () => {
        const playbackControls = component.find('[data-movie-timeline-playback]');
        const renderedMarkup = component.debug();
        const playbackIndex = renderedMarkup.indexOf('data-movie-timeline-playback');
        const timelineTrackIndex = renderedMarkup.indexOf('aria-label="Current timeline position"');

        expect(playbackControls).toHaveLength(1);
        expect(playbackIndex).toBeGreaterThan(-1);
        expect(timelineTrackIndex).toBeGreaterThan(-1);
        expect(playbackIndex).toBeLessThan(timelineTrackIndex);
    });

    test('space does not toggle playback while editing text', () => {
        const event = makeEvent({
            key: ' ',
            code: 'Space',
            target: {tagName: 'INPUT', type: 'text'}
        });

        instance.handleKeyDown(event);

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(manager.playTimeline).not.toHaveBeenCalled();
    });

    test('right arrow advances one frame when no control is focused', () => {
        const event = makeEvent({key: 'ArrowRight', keyCode: 39});

        instance.handleKeyDown(event);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(manager.seekTimeline).toHaveBeenCalledWith(1 / 30);
    });

    test('left arrow moves back one frame when the timeline is focused', () => {
        const timelineControl = {tagName: 'DIV'};
        instance.timelineElement = {contains: target => target === timelineControl};
        instance.scrubberElement = timelineControl;
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {currentTime: 1})
        });
        const event = makeEvent({key: 'ArrowLeft', keyCode: 37, target: timelineControl});

        instance.handleKeyDown(event);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(manager.seekTimeline).toHaveBeenCalledWith(29 / 30);
    });

    test('arrow keys do not move the timeline while editing text or focusing another control', () => {
        const textEvent = makeEvent({
            key: 'ArrowRight',
            keyCode: 39,
            target: {tagName: 'TEXTAREA'}
        });
        const otherButtonEvent = makeEvent({
            key: 'ArrowLeft',
            keyCode: 37,
            target: {tagName: 'BUTTON'}
        });

        instance.handleKeyDown(textEvent);
        instance.handleKeyDown(otherButtonEvent);

        expect(manager.seekTimeline).not.toHaveBeenCalled();
    });

    test('up and down arrows step the focused timeline by one frame', () => {
        const timelineControl = {tagName: 'DIV'};
        instance.timelineElement = {contains: target => target === timelineControl};
        instance.scrubberElement = timelineControl;
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {currentTime: 1})
        });

        instance.handleKeyDown(makeEvent({key: 'ArrowUp', keyCode: 38, target: timelineControl}));
        instance.handleKeyDown(makeEvent({key: 'ArrowDown', keyCode: 40, target: timelineControl}));

        expect(manager.seekTimeline).toHaveBeenNthCalledWith(1, 31 / 30);
        expect(manager.seekTimeline).toHaveBeenNthCalledWith(2, 29 / 30);
    });

    test('home and end seek to the timeline boundaries', () => {
        const timelineControl = {tagName: 'DIV'};
        instance.timelineElement = {contains: target => target === timelineControl};
        instance.scrubberElement = timelineControl;

        instance.handleKeyDown(makeEvent({key: 'Home', keyCode: 36, target: timelineControl}));
        instance.handleKeyDown(makeEvent({key: 'End', keyCode: 35, target: timelineControl}));

        expect(manager.seekTimeline).toHaveBeenNthCalledWith(1, 0);
        expect(manager.seekTimeline).toHaveBeenNthCalledWith(2, 10);
    });

    test('volume slider keeps its native keyboard controls inside the timeline', () => {
        const volumeSlider = {tagName: 'INPUT', type: 'range'};
        instance.timelineElement = {contains: target => target === volumeSlider};
        instance.scrubberElement = {tagName: 'INPUT', type: 'range'};
        const event = makeEvent({key: 'ArrowRight', keyCode: 39, target: volumeSlider});

        instance.handleKeyDown(event);

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(manager.seekTimeline).not.toHaveBeenCalled();
    });

    test('shift+arrow keys move by one second snapped to frames', () => {
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {currentTime: 2})
        });

        instance.handleKeyDown(makeEvent({key: 'ArrowRight', keyCode: 39, shiftKey: true}));
        instance.handleKeyDown(makeEvent({key: 'ArrowLeft', keyCode: 37, shiftKey: true}));

        expect(manager.seekTimeline).toHaveBeenNthCalledWith(1, 3);
        expect(manager.seekTimeline).toHaveBeenNthCalledWith(2, 1);
    });

    test('comma and period step one frame', () => {
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {currentTime: 1})
        });

        instance.handleKeyDown(makeEvent({key: '.'}));
        instance.handleKeyDown(makeEvent({key: ','}));

        expect(manager.seekTimeline).toHaveBeenNthCalledWith(1, 31 / 30);
        expect(manager.seekTimeline).toHaveBeenNthCalledWith(2, 29 / 30);
    });

    test('shift+space stops playback', () => {
        manager.stopTimeline = jest.fn();
        const event = makeEvent({key: ' ', code: 'Space', shiftKey: true});

        instance.handleKeyDown(event);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(manager.stopTimeline).toHaveBeenCalled();
        expect(manager.playTimeline).not.toHaveBeenCalled();
    });

    test('brackets jump to the previous and next keyframe and select it', () => {
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {
                currentTime: 4,
                keyframes: [1, 4, 7]
            })
        });

        instance.handleKeyDown(makeEvent({key: ']'}));
        expect(manager.seekTimeline).toHaveBeenLastCalledWith(7);
        expect(instance.state.selectedKeyframeTime).toBe(7);

        instance.handleKeyDown(makeEvent({key: '['}));
        expect(manager.seekTimeline).toHaveBeenLastCalledWith(1);
        expect(instance.state.selectedKeyframeTime).toBe(1);
    });

    test('K adds a keyframe and Shift+K deletes the selected keyframe', () => {
        component.setState({
            selectedKeyframeTime: 4,
            timeline: Object.assign({}, instance.state.timeline, {
                currentTime: 2,
                keyframes: [1, 4]
            })
        });

        instance.handleKeyDown(makeEvent({key: 'K', shiftKey: true}));
        expect(manager.removeTimelineKeyframe).toHaveBeenCalledWith(2);

        instance.handleKeyDown(makeEvent({key: 'k'}));
        expect(manager.addTimelineKeyframe).toHaveBeenCalledWith(2);
    });

    test('editing shortcuts are ignored while rendering', () => {
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {recording: true})
        });

        instance.handleKeyDown(makeEvent({key: 'k'}));
        instance.handleKeyDown(makeEvent({key: '.'}));

        expect(manager.addTimelineKeyframe).not.toHaveBeenCalled();
        expect(manager.seekTimeline).not.toHaveBeenCalled();
    });

    test('letter shortcuts are ignored while editing text', () => {
        instance.handleKeyDown(makeEvent({key: 'k', target: {tagName: 'INPUT', type: 'text'}}));
        instance.handleKeyDown(makeEvent({key: 'k', target: {isContentEditable: true, tagName: 'DIV'}}));

        expect(manager.addTimelineKeyframe).not.toHaveBeenCalled();
    });

    test('shortcuts work from a focused keyframe marker inside the timeline', () => {
        const marker = {tagName: 'BUTTON'};
        instance.timelineElement = {contains: target => target === marker};

        instance.handleKeyDown(makeEvent({key: 'k', target: marker}));

        expect(manager.addTimelineKeyframe).toHaveBeenCalled();
    });

    test('plus, minus and zero control timeline zoom', () => {
        instance.viewportElement = {
            clientWidth: 640,
            getBoundingClientRect: () => ({left: 0, width: 640}),
            scrollLeft: 0
        };

        instance.handleKeyDown(makeEvent({key: '+', shiftKey: true}));
        expect(instance.state.pixelsPerSecond).toBeCloseTo(90);

        instance.handleKeyDown(makeEvent({key: '-'}));
        instance.handleKeyDown(makeEvent({key: '-'}));
        expect(instance.state.pixelsPerSecond).toBeCloseTo(57.6);

        instance.handleKeyDown(makeEvent({key: '0'}));
        expect(instance.state.pixelsPerSecond).toBe(72);
    });

    test('backslash fits the whole timeline in the viewport', () => {
        instance.viewportElement = {clientWidth: 502, scrollLeft: 200};

        instance.handleKeyDown(makeEvent({key: '\\'}));

        expect(instance.state.pixelsPerSecond).toBe(50);
        expect(instance.viewportElement.scrollLeft).toBe(0);
    });

    test('question mark toggles the keyboard shortcut panel and Escape closes it', () => {
        instance.handleKeyDown(makeEvent({key: '?', shiftKey: true}));
        component.update();
        expect(component.find(ShortcutsPanel)).toHaveLength(1);

        const escape = makeEvent({key: 'Escape'});
        instance.handleKeyDown(escape);
        component.update();
        expect(escape.preventDefault).toHaveBeenCalled();
        expect(component.find(ShortcutsPanel)).toHaveLength(0);
    });

    test('Ctrl+E toggles rendering settings', () => {
        const event = makeEvent({ctrlKey: true, key: 'e'});

        instance.handleKeyDown(event);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(instance.state.settingsOpen).toBe(true);
    });

    test('Ctrl+Enter in rendering settings starts the export', () => {
        instance.handleToggleSettings();
        const event = makeEvent({ctrlKey: true, key: 'Enter', stopPropagation: jest.fn()});

        instance.handleSettingsKeyDown(event);

        expect(manager.renderAndExportTimeline).toHaveBeenCalled();
    });

    test('renders a scrollable ruler instead of a range input', () => {
        expect(component.find('[role="slider"]')).toHaveLength(1);
        expect(component.find('input[type="range"]')).toHaveLength(0);
        expect(component.find('[aria-label="Timeline zoom"]')).toHaveLength(1);
    });

    test('does not render code ranges or determinism diagnostics', () => {
        expect(component.find('[aria-label="Code-derived active ranges"]')).toHaveLength(0);
        expect(component.find('[aria-label="Frame determinism warnings"]')).toHaveLength(0);
    });

    test('adds, selects, seeks to, and deletes time-ordered keyframes', () => {
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {
                currentTime: 4,
                keyframes: [1, 4, 7]
            })
        });

        instance.handleAddKeyframe();
        expect(manager.addTimelineKeyframe).toHaveBeenCalledWith(4);

        const marker = component.find('button[aria-label="Keyframe 2, 00:04.00"]');
        marker.simulate('click', {
            currentTarget: {value: '4'},
            stopPropagation: jest.fn()
        });
        expect(manager.seekTimeline).toHaveBeenCalledWith(4);
        expect(instance.state.selectedKeyframeTime).toBe(4);

        instance.handleDeleteKeyframe();
        expect(manager.removeTimelineKeyframe).toHaveBeenCalledWith(2);
        expect(instance.state.selectedKeyframeTime).toBeNull();
    });

    test('does not treat an unselected keyframe at time zero as selected', () => {
        component.setState({
            selectedKeyframeTime: null,
            timeline: Object.assign({}, instance.state.timeline, {keyframes: [0, 2]})
        });

        expect(component.find('button[aria-label="Keyframe 1, 00:00.00"]').prop('aria-pressed')).toBe(false);
        expect(component.find('button[aria-label="Delete selected keyframe"]').prop('disabled')).toBe(true);
    });

    test('keeps fractional ruler labels accurate at high zoom', () => {
        component.setState({pixelsPerSecond: 320, viewportWidth: 640});

        expect(component.text()).toContain('0.5s');
        expect(component.text()).toContain('1.5s');
    });

    test('clicking the ruler seeks using its scrolled and zoomed position', () => {
        instance.viewportElement = {
            getBoundingClientRect: () => ({left: 100}),
            scrollLeft: 144
        };
        instance.seekFromClientX(172);

        expect(manager.seekTimeline).toHaveBeenCalledWith(3);
    });

    test('vertical wheel input scrolls time horizontally', () => {
        instance.viewportElement = {
            clientHeight: 120,
            scrollHeight: 120,
            scrollLeft: 144
        };
        const event = {
            ctrlKey: false,
            deltaX: 0,
            deltaY: 40,
            metaKey: false,
            preventDefault: jest.fn()
        };

        instance.handleTimelineWheel(event);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(instance.viewportElement.scrollLeft).toBe(184);
    });

    test('zoom keeps the time under the viewport center anchored', () => {
        instance.viewportElement = {
            getBoundingClientRect: () => ({left: 0, width: 400}),
            scrollLeft: 160
        };

        instance.handleZoomIn();

        expect(instance.state.pixelsPerSecond).toBe(90);
        expect(instance.viewportElement.scrollLeft).toBe(250);
    });

    test('zooms out to 5 percent for long timelines', () => {
        instance.viewportElement = {
            getBoundingClientRect: () => ({left: 0, width: 480}),
            scrollLeft: 0
        };
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {duration: 200})
        });

        for (let attempt = 0; attempt < 20; attempt++) instance.handleZoomOut();

        expect(instance.state.pixelsPerSecond).toBe(3.6);
        expect(component.find('button[aria-label="Zoom out timeline"]').prop('disabled')).toBe(true);
    });

    test('Render / export applies settings and renders fresh frames before exporting', async () => {
        component.setState({
            draft: {
                duration: '12',
                exportFormat: 'mp4',
                framerate: '24',
                height: '1080',
                rangeEnd: '12',
                rangeStart: '0',
                reuseFrames: false,
                width: '1920'
            },
            settingsOpen: true
        });

        await instance.handleExport();

        expect(manager.updateTimelineSettings).toHaveBeenCalledWith({
            duration: 12,
            exportFormat: 'mp4',
            framerate: 24,
            height: 1080,
            rangeEnd: 12,
            rangeStart: 0,
            reuseFrames: false,
            width: 1920
        });
        expect(manager.renderAndExportTimeline).toHaveBeenCalledWith({
            end: 12,
            format: 'mp4',
            reuseFrames: false,
            start: 0
        });
        expect(instance.state.exporting).toBe(false);
    });

    test('Render / export is available without pre-rendered frames', () => {
        component.setState({
            draft: Object.assign({}, instance.state.timeline),
            settingsOpen: true
        });

        const exportButton = settingsPanel(component).find('button').filterWhere(button =>
            button.text() === 'Render / export'
        );

        expect(exportButton).toHaveLength(1);
        expect(exportButton.prop('disabled')).toBe(false);
    });

    test('rendering settings omit standalone frame actions', () => {
        component.setState({
            draft: Object.assign({}, instance.state.timeline),
            settingsOpen: true
        });

        expect(settingsPanel(component).text()).not.toContain('Clear frames');
        expect(settingsPanel(component).text()).not.toContain('Render frames');
    });

    test('a preset sets the size and frame rate, and editing those makes it custom', () => {
        component.setState({
            draft: Object.assign({}, instance.state.timeline),
            settingsOpen: true
        });
        const edit = (name, value) => instance.handleDraftChange({target: {name, value}});
        const getPreset = () => settingsPanel(component).find('select[name="preset"]').prop('value');

        expect(getPreset()).toBe('custom');
        edit('preset', 'final-4k');
        expect(getPreset()).toBe('final-4k');
        expect(instance.state.draft).toMatchObject({framerate: 30, height: 2160, width: 3840});
        edit('rangeEnd', '5');
        expect(getPreset()).toBe('final-4k');
        edit('width', '1000');
        expect(getPreset()).toBe('custom');
        expect(instance.state.draft).toMatchObject({framerate: 30, height: 2160, width: '1000'});
    });

    test('rendering settings do not show the legacy Audio selector', () => {
        component.setState({
            draft: Object.assign({}, instance.state.timeline),
            settingsOpen: true
        });

        expect(settingsPanel(component).find('select[name="sound"]')).toHaveLength(0);
        expect(settingsPanel(component).find('label span')
            .filterWhere(label => label.text() === 'Audio')).toHaveLength(0);
    });

    test('rendering settings preserve output resolution independently from the stage size', () => {
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {
                height: 1080,
                width: 1920
            })
        });

        instance.handleToggleSettings();

        expect(instance.state.draft.height).toBe(1080);
        expect(instance.state.draft.width).toBe(1920);
        expect(settingsPanel(component).text()).toContain('The stage stays at 480×360');
    });
});

describe('Timeline time value editing', () => {
    let component;
    let instance;
    let manager;
    const body = {};

    beforeAll(() => {
        global.document = {body};
    });

    afterAll(() => {
        delete global.document;
    });

    beforeEach(() => {
        component = shallow(
            <Timeline
                customStageSize={{height: 360, width: 480}}
                framerate={30}
                vm={Object.create(VM.prototype)}
            />,
            {disableLifecycleMethods: true}
        );
        instance = component.instance();
        manager = new EventEmitter();
        manager.timeline = {currentTime: 2, duration: 10, playing: false, recording: false};
        manager.getTimelineState = () => Object.assign({}, manager.timeline);
        manager.seekTimeline = jest.fn(seconds => {
            manager.timeline.currentTime = Math.round(Math.max(0, Math.min(10, seconds)) * 30) / 30;
            manager.emit('timelineChanged', manager.getTimelineState());
        });
        manager.pauseTimeline = jest.fn();
        manager.playTimeline = jest.fn();
        manager.updateTimelineSettings = jest.fn();
        instance.manager = manager;
        component.setState({
            draft: Object.assign({}, instance.state.timeline, {rangeEnd: 8, rangeStart: 1}),
            settingsOpen: true
        });
    });

    afterEach(() => {
        instance.endTimeInput();
    });

    const rangeStartInput = () => settingsPanel(component).find('input[name="rangeStart"]');

    test('range start previews on the timeline, follows the playhead and restores it on blur', () => {
        rangeStartInput().simulate('focus', {target: {name: 'rangeStart'}});
        expect(manager.seekTimeline).toHaveBeenLastCalledWith(1);

        rangeStartInput().simulate('change', {target: {name: 'rangeStart', type: 'number', value: '4'}});
        expect(manager.seekTimeline).toHaveBeenLastCalledWith(4);

        // Dragging the playhead writes its time into the draft.
        manager.seekTimeline(6);
        expect(instance.state.draft.rangeStart).toBe('6');

        rangeStartInput().simulate('blur');
        expect(manager.seekTimeline).toHaveBeenLastCalledWith(2);
        expect(instance.state.draft.rangeStart).toBe('6');
    });

    test('Enter commits the range value by leaving the input', () => {
        const target = {blur: jest.fn(), name: 'rangeEnd'};
        const event = {key: 'Enter', metaKey: false, ctrlKey: false, preventDefault: jest.fn(), target};

        settingsPanel(component).find('input[name="rangeEnd"]').simulate('keydown', event);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(target.blur).toHaveBeenCalled();
    });

    test('timeline shortcuts stay off and keyframe clicks keep the value focused while editing', () => {
        rangeStartInput().simulate('focus', {target: {name: 'rangeStart'}});
        manager.seekTimeline.mockClear();

        // Focus may sit on a non-text control (for example a keyframe marker) while the value is edited.
        ['ArrowRight', '.', ',', 'Home', 'k'].forEach(key => {
            const event = {altKey: false, ctrlKey: false, key, metaKey: false, preventDefault: jest.fn(), target: body};
            instance.handleKeyDown(event);
            expect(event.preventDefault).not.toHaveBeenCalled();
        });
        expect(manager.seekTimeline).not.toHaveBeenCalled();

        const markerEvent = {preventDefault: jest.fn(), stopPropagation: jest.fn()};
        instance.handleMarkerMouseDown(markerEvent);
        expect(markerEvent.preventDefault).toHaveBeenCalled();

        instance.endTimeInput();
        const idleMarkerEvent = {preventDefault: jest.fn(), stopPropagation: jest.fn()};
        instance.handleMarkerMouseDown(idleMarkerEvent);
        expect(idleMarkerEvent.preventDefault).not.toHaveBeenCalled();
    });

    test('closing the settings ends the range edit', () => {
        rangeStartInput().simulate('focus', {target: {name: 'rangeStart'}});
        manager.seekTimeline(5);

        instance.handleSettingsKeyDown({key: 'Escape', stopPropagation: jest.fn()});

        expect(manager.seekTimeline).toHaveBeenLastCalledWith(2);
        expect(manager.listenerCount('timelineChanged')).toBe(0);
    });
});
