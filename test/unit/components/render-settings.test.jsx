import EventEmitter from 'events';
import React from 'react';
import {shallow} from 'enzyme';
import VM from 'scratch-vm';

import SettingsPanel from '../../../src/components/timeline/settings-panel';
import {RenderSettings} from '../../../src/components/timeline/render-settings';
import reducer, {closeRenderSettings, openRenderSettings} from '../../../src/reducers/modals';

const settingsPanel = component => component.find(SettingsPanel).dive();

const makeEvent = overrides => Object.assign({
    altKey: false,
    code: '',
    ctrlKey: false,
    key: '',
    keyCode: 0,
    metaKey: false,
    preventDefault: jest.fn(),
    shiftKey: false,
    stopPropagation: jest.fn()
}, overrides);

const render = props => shallow(
    <RenderSettings
        customStageSize={{height: 360, width: 480}}
        framerate={30}
        vm={Object.create(VM.prototype)}
        onClose={jest.fn()}
        onOpen={jest.fn()}
        {...props}
    />,
    {disableLifecycleMethods: true}
);

describe('Render settings modal state', () => {
    test('opens and closes through the modals reducer', () => {
        const opened = reducer(undefined, openRenderSettings()); // eslint-disable-line no-undefined
        expect(opened.renderSettings).toBe(true);
        expect(reducer(opened, closeRenderSettings()).renderSettings).toBe(false);
    });
});

describe('Render settings dialog', () => {
    let component;
    let instance;
    let manager;

    beforeEach(() => {
        component = render({open: true});
        instance = component.instance();
        manager = {
            renderAndExportTimeline: jest.fn(() => Promise.resolve()),
            updateTimelineSettings: jest.fn()
        };
        instance.manager = manager;
    });

    test('shows nothing while closed', () => {
        component.setProps({open: false});
        component.setState({draft: Object.assign({}, instance.state.timeline)});

        expect(component.find(SettingsPanel)).toHaveLength(0);
    });

    test('opening starts the draft from the current timeline settings', () => {
        component.setState({
            timeline: Object.assign({}, instance.state.timeline, {height: 1080, width: 1920})
        });

        instance.componentDidUpdate({open: false});

        expect(instance.state.draft.height).toBe(1080);
        expect(instance.state.draft.width).toBe(1920);
        expect(settingsPanel(component).text()).toContain('The stage stays at 480×360');
    });

    test('Ctrl+E opens the dialog, and closes it once open', () => {
        const closed = render({open: false});
        const openEvent = makeEvent({ctrlKey: true, key: 'e'});
        closed.instance().handleKeyDown(openEvent);
        expect(openEvent.preventDefault).toHaveBeenCalled();
        expect(closed.instance().props.onOpen).toHaveBeenCalled();

        const closeEvent = makeEvent({ctrlKey: true, key: 'e'});
        instance.handleKeyDown(closeEvent);
        expect(instance.props.onClose).toHaveBeenCalled();
    });

    test('Ctrl+E does not open the dialog while rendering', () => {
        const closed = render({open: false});
        closed.setState({timeline: Object.assign({}, closed.instance().state.timeline, {recording: true})});

        closed.instance().handleKeyDown(makeEvent({ctrlKey: true, key: 'e'}));

        expect(closed.instance().props.onOpen).not.toHaveBeenCalled();
    });

    test('other keys and modifier combinations are ignored', () => {
        const event = makeEvent({ctrlKey: true, key: 'e', shiftKey: true});
        instance.handleKeyDown(event);
        instance.handleKeyDown(makeEvent({key: 'e'}));

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(instance.props.onClose).not.toHaveBeenCalled();
    });

    test('Escape in the dialog closes it', () => {
        instance.handlePanelKeyDown(makeEvent({key: 'Escape'}));

        expect(instance.props.onClose).toHaveBeenCalled();
    });

    test('Ctrl+Enter in the dialog starts the export', () => {
        instance.openDraft();

        instance.handlePanelKeyDown(makeEvent({ctrlKey: true, key: 'Enter'}));

        expect(manager.renderAndExportTimeline).toHaveBeenCalled();
    });

    test('the dialog takes focus as it opens', () => {
        const element = {focus: jest.fn()};

        instance.setPanelElement(element);
        instance.setPanelElement(element);

        expect(element.focus).toHaveBeenCalledTimes(1);
    });

    test('Apply saves the settings and closes the dialog', () => {
        component.setState({
            draft: Object.assign({}, instance.state.timeline, {
                exportFormat: 'webm',
                rangeEnd: '4',
                rangeStart: '1'
            })
        });

        settingsPanel(component).find('button').filterWhere(button => button.text() === 'Apply')
            .simulate('click');

        expect(manager.updateTimelineSettings).toHaveBeenCalledWith(expect.objectContaining({
            exportFormat: 'webm',
            rangeEnd: 4,
            rangeStart: 1
        }));
        expect(instance.props.onClose).toHaveBeenCalled();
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
            }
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

    test('an export failure is shown in the dialog', async () => {
        manager.renderAndExportTimeline = jest.fn(() => Promise.reject(new Error('Encoder unavailable')));
        instance.openDraft();

        await instance.handleExport();

        expect(instance.state.exporting).toBe(false);
        expect(settingsPanel(component).text()).toContain('Encoder unavailable');
    });

    test('Render / export is available without pre-rendered frames', () => {
        instance.openDraft();

        const exportButton = settingsPanel(component).find('button').filterWhere(button =>
            button.text() === 'Render / export'
        );

        expect(exportButton).toHaveLength(1);
        expect(exportButton.prop('disabled')).toBe(false);
    });

    test('rendering settings omit standalone frame actions', () => {
        instance.openDraft();

        expect(settingsPanel(component).text()).not.toContain('Clear frames');
        expect(settingsPanel(component).text()).not.toContain('Render frames');
    });

    test('a preset sets the size and frame rate, and editing those makes it custom', () => {
        instance.openDraft();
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
        instance.openDraft();

        expect(settingsPanel(component).find('select[name="sound"]')).toHaveLength(0);
        expect(settingsPanel(component).find('label span')
            .filterWhere(label => label.text() === 'Audio')).toHaveLength(0);
    });
});

describe('Render settings time value editing', () => {
    let component;
    let instance;
    let manager;

    beforeEach(() => {
        component = render({open: true});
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
            draft: Object.assign({}, instance.state.timeline, {rangeEnd: 8, rangeStart: 1})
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

    test('closing the dialog ends the range edit', () => {
        rangeStartInput().simulate('focus', {target: {name: 'rangeStart'}});
        manager.seekTimeline(5);

        instance.handlePanelKeyDown({key: 'Escape', stopPropagation: jest.fn()});

        expect(manager.seekTimeline).toHaveBeenLastCalledWith(2);
        expect(manager.listenerCount('timelineChanged')).toBe(0);
    });

    test('closing the dialog from the menu bar also ends the range edit', () => {
        rangeStartInput().simulate('focus', {target: {name: 'rangeStart'}});
        manager.seekTimeline(5);

        component.setProps({open: false});
        instance.componentDidUpdate({open: true});

        expect(manager.seekTimeline).toHaveBeenLastCalledWith(2);
        expect(manager.listenerCount('timelineChanged')).toBe(0);
    });
});
