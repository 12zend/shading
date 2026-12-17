import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'scratch-vm';

import installMovieAssetManager from '../../../scratch-vm/src/lib/movie-asset-manager';
import formatTime from '../../lib/timecode';
import {beginTimelineTimeInput, isEditingTimelineTimeInput} from '../../lib/timeline-time-input';
import {getWaveformPath, subscribeTimelineWaveform} from '../../lib/timeline-waveform';

import {getShortcutGroups, getShortcutKey, isModifierPressed, withModifier} from './shortcuts';

import {
    CloseIcon,
    GearIcon,
    KeyframeAddIcon,
    KeyframeRemoveIcon,
    PauseIcon,
    PlayIcon,
    ZoomInIcon,
    ZoomOutIcon
} from './icons.jsx';
import styles from './timeline.css';

const DEFAULT_PIXELS_PER_SECOND = 72;
const MIN_ZOOM_PERCENT = 5;
const MIN_PIXELS_PER_SECOND = DEFAULT_PIXELS_PER_SECOND * (MIN_ZOOM_PERCENT / 100);
const MAX_PIXELS_PER_SECOND = 320;
const ZOOM_FACTOR = 1.25;
const COMPACT_TIMELINE_WIDTH = 360;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const formatRulerTime = seconds => {
    if (seconds >= 60) {
        const minutes = Math.floor(seconds / 60);
        const remaining = Number((seconds - (minutes * 60)).toFixed(1));
        const remainingText = Number.isInteger(remaining) ? String(remaining) : remaining.toFixed(1);
        return `${minutes}:${remaining < 10 ? '0' : ''}${remainingText}`;
    }
    return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
};

const getMajorTickStep = pixelsPerSecond => {
    const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    return steps.find(step => step * pixelsPerSecond >= 72) || steps[steps.length - 1];
};

class Timeline extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            draft: null,
            exporting: false,
            exportError: '',
            pixelsPerSecond: DEFAULT_PIXELS_PER_SECOND,
            scrollLeft: 0,
            selectedKeyframeTime: null,
            settingsOpen: false,
            shortcutsOpen: false,
            viewportWidth: 0,
            waveform: null,
            timeline: {
                currentTime: 0,
                duration: 10,
                frameCount: 0,
                framerate: props.framerate,
                height: props.customStageSize.height,
                keyframes: [],
                playing: false,
                recording: false,
                width: props.customStageSize.width
            }
        };
        this.handleTimelineChanged = this.handleTimelineChanged.bind(this);
        this.handleRenderingFramesChanged = this.handleRenderingFramesChanged.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handlePlayPause = this.handlePlayPause.bind(this);
        this.handleStepFrame = this.handleStepFrame.bind(this);
        this.handleStop = this.handleStop.bind(this);
        this.handleSettingsKeyDown = this.handleSettingsKeyDown.bind(this);
        this.handleToggleSettings = this.handleToggleSettings.bind(this);
        this.handleToggleShortcuts = this.handleToggleShortcuts.bind(this);
        this.handleShortcutsKeyDown = this.handleShortcutsKeyDown.bind(this);
        this.handleDraftChange = this.handleDraftChange.bind(this);
        this.handleTimeInputBlur = this.handleTimeInputBlur.bind(this);
        this.handleTimeInputFocus = this.handleTimeInputFocus.bind(this);
        this.handleTimeInputKeyDown = this.handleTimeInputKeyDown.bind(this);
        this.handleSaveSettings = this.handleSaveSettings.bind(this);
        this.handleExport = this.handleExport.bind(this);
        this.handleMarkerMouseDown = this.handleMarkerMouseDown.bind(this);
        this.handleAddKeyframe = this.handleAddKeyframe.bind(this);
        this.handleDeleteKeyframe = this.handleDeleteKeyframe.bind(this);
        this.handleKeyframeClick = this.handleKeyframeClick.bind(this);
        this.handleRulerMouseDown = this.handleRulerMouseDown.bind(this);
        this.handleScrubEnd = this.handleScrubEnd.bind(this);
        this.handleScrubMove = this.handleScrubMove.bind(this);
        this.handleScroll = this.handleScroll.bind(this);
        this.handleTimelineWheel = this.handleTimelineWheel.bind(this);
        this.handleZoomIn = this.handleZoomIn.bind(this);
        this.handleZoomOut = this.handleZoomOut.bind(this);
        this.handleZoomToFit = this.handleZoomToFit.bind(this);
        this.measureTimelineViewport = this.measureTimelineViewport.bind(this);
        this.handleSimulationCacheChanged = this.handleSimulationCacheChanged.bind(this);
    }


    componentDidMount () {
        this.unmounted = false;
        this.manager = installMovieAssetManager(this.props.vm);
        this.manager.on('timelineChanged', this.handleTimelineChanged);
        this.manager.on('renderingFramesChanged', this.handleRenderingFramesChanged);
        this.manager.on('simulationCacheChanged', this.handleSimulationCacheChanged);
        this.handleSimulationCacheChanged(this.manager.getSimulationCacheRanges ?
            this.manager.getSimulationCacheRanges() : {});
        document.addEventListener('keydown', this.handleKeyDown);
        if (typeof ResizeObserver === 'function') {
            this.resizeObserver = new ResizeObserver(this.measureTimelineViewport);
            if (this.viewportElement) this.resizeObserver.observe(this.viewportElement);
        } else if (typeof window !== 'undefined') {
            window.addEventListener('resize', this.measureTimelineViewport);
        }
        this.measureTimelineViewport();
        this.handleTimelineChanged(this.manager.getTimelineState());
        this.unsubscribeWaveform = subscribeTimelineWaveform(this.props.vm, waveform => {
            if (!this.unmounted) this.setState({waveform});
        });
    }

    componentDidUpdate (prevProps, prevState) {
        const timeline = this.state.timeline;
        if (timeline.playing && timeline.currentTime !== prevState.timeline.currentTime) {
            this.keepPlayheadVisible();
        }
    }

    componentWillUnmount () {
        this.unmounted = true;
        this.endTimeInput();
        if (this.unsubscribeWaveform) this.unsubscribeWaveform();
        if (!this.manager) return;
        this.manager.removeListener('timelineChanged', this.handleTimelineChanged);
        this.manager.removeListener('renderingFramesChanged', this.handleRenderingFramesChanged);
        this.manager.removeListener('simulationCacheChanged', this.handleSimulationCacheChanged);
        document.removeEventListener('keydown', this.handleKeyDown);
        document.removeEventListener('mousemove', this.handleScrubMove);
        document.removeEventListener('mouseup', this.handleScrubEnd);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (typeof window !== 'undefined') {
            window.removeEventListener('resize', this.measureTimelineViewport);
        }
    }

    // Keep the computed simulation ranges (seconds, merged across simulations) for the cache bar.
    handleSimulationCacheChanged (rangesByName) {
        if (this.unmounted) return;
        const ranges = Object.values(rangesByName || {}).reduce((all, list) => all.concat(list), [])
            .sort((a, b) => a.start - b.start);
        const merged = [];
        for (const range of ranges) {
            const last = merged[merged.length - 1];
            if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
            else merged.push({start: range.start, end: range.end});
        }
        const key = JSON.stringify(merged);
        if (key === this.simulationRangesKey) return;
        this.simulationRangesKey = key;
        this.setState({simulationRanges: merged});
    }

    measureTimelineViewport () {
        if (!this.viewportElement) return;
        const viewportWidth = this.viewportElement.clientWidth;
        if (viewportWidth !== this.state.viewportWidth) this.setState({viewportWidth});
    }

    handleTimelineChanged (timeline) {
        this.setState(state => {
            const keyframes = Array.isArray(timeline.keyframes) ? timeline.keyframes : [];
            const selectedStillExists = state.selectedKeyframeTime !== null && keyframes.some(time => (
                Math.abs(time - state.selectedKeyframeTime) <= 1e-9
            ));
            return {
                selectedKeyframeTime: selectedStillExists ? state.selectedKeyframeTime : null,
                timeline
            };
        });
    }

    handleRenderingFramesChanged (frameCount) {
        this.setState(state => ({
            timeline: Object.assign({}, state.timeline, {frameCount})
        }));
    }

    handleKeyDown (event) {
        const key = getShortcutKey(event);
        const target = event.target;
        const tagName = target && target.tagName ? target.tagName.toLowerCase() : '';
        const isTimelineTarget = Boolean(
            this.timelineElement && target && this.timelineElement.contains(target)
        );
        const isTimelineScrubber = isTimelineTarget && target === this.scrubberElement;
        const isFormControl = tagName === 'input' || tagName === 'textarea' || tagName === 'select';
        const isInteractiveControl = isFormControl || tagName === 'button' || tagName === 'a';
        const isEditingText = (isFormControl && !isTimelineScrubber) || Boolean(target && target.isContentEditable);

        if (event.altKey) return;
        if (event.ctrlKey || event.metaKey) {
            if (!isModifierPressed(event) || event.shiftKey || key !== 'e') return;
            event.preventDefault();
            if (!this.state.timeline.recording) this.handleToggleSettings();
            return;
        }

        if (key === 'Escape') {
            if (this.state.shortcutsOpen) {
                event.preventDefault();
                this.setState({shortcutsOpen: false});
            }
            return;
        }

        // Typing a time value uses the arrow and period keys, and the timeline previews the value meanwhile.
        if (isEditingText || isEditingTimelineTimeInput()) return;

        if (key === 'space') {
            if (event.repeat || (isInteractiveControl && !isTimelineScrubber)) return;
            event.preventDefault();
            if (event.shiftKey) {
                this.handleStop();
            } else {
                this.handlePlayPause();
            }
            return;
        }

        // Other shortcuts apply when nothing is focused, or when focus is on a
        // non-text control inside the timeline (for example a keyframe marker).
        const hasNoFocusedControl = !target || target === document || target === document.body;
        const canUseShortcut = hasNoFocusedControl || isTimelineScrubber ||
            (isTimelineTarget && !isFormControl);
        if (!canUseShortcut) return;

        const viewAction = {
            '?': () => this.handleToggleShortcuts(),
            '+': () => this.handleZoomIn(),
            '=': () => this.handleZoomIn(),
            '-': () => this.handleZoomOut(),
            '_': () => this.handleZoomOut(),
            '0': () => this.setZoom(DEFAULT_PIXELS_PER_SECOND),
            '\\': () => this.handleZoomToFit(),
            '¥': () => this.handleZoomToFit()
        }[key];
        if (viewAction) {
            event.preventDefault();
            viewAction();
            return;
        }

        const editAction = {
            'ArrowLeft': () => this.handleStepSeconds(event.shiftKey ? -1 : 0, -1),
            'ArrowDown': () => this.handleStepSeconds(event.shiftKey ? -1 : 0, -1),
            'ArrowRight': () => this.handleStepSeconds(event.shiftKey ? 1 : 0, 1),
            'ArrowUp': () => this.handleStepSeconds(event.shiftKey ? 1 : 0, 1),
            ',': () => this.handleStepFrame(-1),
            '<': () => this.handleStepFrame(-1),
            '.': () => this.handleStepFrame(1),
            '>': () => this.handleStepFrame(1),
            'Home': () => this.manager.seekTimeline(0),
            'End': () => this.manager.seekTimeline(this.state.timeline.duration),
            '[': () => this.handleJumpToKeyframe(-1),
            '{': () => this.handleJumpToKeyframe(-1),
            ']': () => this.handleJumpToKeyframe(1),
            '}': () => this.handleJumpToKeyframe(1),
            'k': () => (event.shiftKey ? this.handleDeleteKeyframe() : this.handleAddKeyframe())
        }[key];
        if (!editAction || this.state.timeline.recording) return;
        if (key === 'k' && event.repeat) return;
        event.preventDefault();
        editAction();
    }

    handlePlayPause () {
        if (this.state.timeline.playing) {
            this.manager.pauseTimeline();
        } else {
            this.manager.playTimeline();
        }
    }

    handleStepFrame (direction) {
        const timeline = this.state.timeline;
        const framerate = Math.max(1, Number(timeline.framerate) || 1);
        const currentFrame = Math.round(timeline.currentTime * framerate);
        const nextTime = (currentFrame + direction) / framerate;
        this.manager.seekTimeline(Math.max(0, Math.min(timeline.duration, nextTime)));
    }

    handleStepSeconds (seconds, frames) {
        if (!seconds) {
            this.handleStepFrame(frames);
            return;
        }
        const timeline = this.state.timeline;
        const framerate = Math.max(1, Number(timeline.framerate) || 1);
        const nextFrame = Math.round((timeline.currentTime + seconds) * framerate);
        this.manager.seekTimeline(clamp(nextFrame / framerate, 0, timeline.duration));
    }

    handleJumpToKeyframe (direction) {
        const keyframes = Array.isArray(this.state.timeline.keyframes) ? this.state.timeline.keyframes : [];
        const currentTime = this.state.timeline.currentTime;
        const epsilon = 1e-6;
        const time = direction < 0 ?
            keyframes.filter(keyframe => keyframe < currentTime - epsilon).pop() :
            keyframes.find(keyframe => keyframe > currentTime + epsilon);
        if (typeof time !== 'number') return;
        this.setState({selectedKeyframeTime: time});
        this.manager.seekTimeline(time);
    }

    handleStop () {
        this.manager.stopTimeline();
    }

    seekFromClientX (clientX) {
        if (!this.viewportElement) return;
        const rect = this.viewportElement.getBoundingClientRect();
        const contentX = this.viewportElement.scrollLeft + clientX - rect.left;
        const time = clamp(
            contentX / this.state.pixelsPerSecond,
            0,
            this.state.timeline.duration
        );
        this.manager.seekTimeline(time);
    }

    handleRulerMouseDown (event) {
        if (event.button !== 0 || this.state.timeline.recording) return;
        event.preventDefault();
        this.scrubbing = true;
        this.seekFromClientX(event.clientX);
        document.addEventListener('mousemove', this.handleScrubMove);
        document.addEventListener('mouseup', this.handleScrubEnd);
    }

    handleScrubMove (event) {
        if (!this.scrubbing) return;
        event.preventDefault();
        this.seekFromClientX(event.clientX);
    }

    handleScrubEnd () {
        this.scrubbing = false;
        document.removeEventListener('mousemove', this.handleScrubMove);
        document.removeEventListener('mouseup', this.handleScrubEnd);
    }

    handleAddKeyframe () {
        const time = this.state.timeline.currentTime;
        this.manager.addTimelineKeyframe(time);
        this.setState({selectedKeyframeTime: time});
    }

    handleDeleteKeyframe () {
        const keyframes = Array.isArray(this.state.timeline.keyframes) ? this.state.timeline.keyframes : [];
        if (this.state.selectedKeyframeTime === null) return;
        const index = keyframes.findIndex(time => (
            Math.abs(time - this.state.selectedKeyframeTime) <= 1e-9
        ));
        if (index < 0) return;
        this.manager.removeTimelineKeyframe(index + 1);
        this.setState({selectedKeyframeTime: null});
    }

    handleKeyframeClick (event) {
        event.stopPropagation();
        const time = Number(event.currentTarget.value);
        this.setState({selectedKeyframeTime: time});
        this.manager.seekTimeline(time);
    }

    handleMarkerMouseDown (event) {
        event.stopPropagation();
        // Keep the time value being typed focused, so clicking a keyframe writes its time into the value.
        if (isEditingTimelineTimeInput()) event.preventDefault();
    }

    handleScroll (event) {
        const scrollLeft = event.currentTarget.scrollLeft;
        if (Math.abs(scrollLeft - this.state.scrollLeft) > 0.5) this.setState({scrollLeft});
    }

    handleTimelineWheel (event) {
        if (!this.viewportElement) return;
        if (event.ctrlKey || event.metaKey) {
            event.preventDefault();
            this.setZoom(
                this.state.pixelsPerSecond * (event.deltaY < 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR),
                event.clientX
            );
            return;
        }
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
            event.preventDefault();
            this.viewportElement.scrollLeft += event.deltaY;
        }
    }

    setZoom (pixelsPerSecond, anchorClientX) {
        if (!this.viewportElement) return;
        const nextPixelsPerSecond = clamp(
            pixelsPerSecond,
            MIN_PIXELS_PER_SECOND,
            MAX_PIXELS_PER_SECOND
        );
        if (nextPixelsPerSecond === this.state.pixelsPerSecond) return;
        const rect = this.viewportElement.getBoundingClientRect();
        const anchorOffset = Number.isFinite(anchorClientX) ?
            clamp(anchorClientX - rect.left, 0, rect.width) : rect.width / 2;
        const anchorTime = (this.viewportElement.scrollLeft + anchorOffset) /
            this.state.pixelsPerSecond;
        this.setState({pixelsPerSecond: nextPixelsPerSecond}, () => {
            this.viewportElement.scrollLeft = (anchorTime * nextPixelsPerSecond) - anchorOffset;
        });
    }

    handleZoomIn () {
        this.setZoom(this.state.pixelsPerSecond * ZOOM_FACTOR);
    }

    handleZoomOut () {
        this.setZoom(this.state.pixelsPerSecond / ZOOM_FACTOR);
    }

    handleZoomToFit () {
        if (!this.viewportElement) return;
        const duration = Math.max(0.001, Number(this.state.timeline.duration) || 0);
        const available = Math.max(1, this.viewportElement.clientWidth - 2);
        const pixelsPerSecond = clamp(available / duration, MIN_PIXELS_PER_SECOND, MAX_PIXELS_PER_SECOND);
        this.setState({pixelsPerSecond}, () => {
            if (this.viewportElement) this.viewportElement.scrollLeft = 0;
        });
    }

    keepPlayheadVisible () {
        if (!this.viewportElement) return;
        const playheadX = this.state.timeline.currentTime * this.state.pixelsPerSecond;
        const left = this.viewportElement.scrollLeft;
        const right = left + this.viewportElement.clientWidth;
        const padding = Math.min(48, this.viewportElement.clientWidth * 0.15);
        if (playheadX < left + padding) {
            this.viewportElement.scrollLeft = Math.max(0, playheadX - padding);
        } else if (playheadX > right - padding) {
            this.viewportElement.scrollLeft = playheadX - this.viewportElement.clientWidth + padding;
        }
    }

    getRulerTicks () {
        const pixelsPerSecond = this.state.pixelsPerSecond;
        const majorStep = getMajorTickStep(pixelsPerSecond);
        const divisions = 5;
        const minorStep = majorStep / divisions;
        const fallbackWidth = Math.min(
            this.state.timeline.duration * pixelsPerSecond,
            800
        );
        const viewportWidth = this.state.viewportWidth || fallbackWidth;
        const visibleStart = Math.max(0, this.state.scrollLeft / pixelsPerSecond);
        const visibleEnd = Math.min(
            this.state.timeline.duration,
            (this.state.scrollLeft + viewportWidth) / pixelsPerSecond
        );
        const firstIndex = Math.max(0, Math.floor(visibleStart / minorStep) - 1);
        const lastIndex = Math.ceil(visibleEnd / minorStep) + 1;
        const ticks = [];
        for (let index = firstIndex; index <= lastIndex; index++) {
            const time = Number((index * minorStep).toFixed(6));
            if (time > this.state.timeline.duration) break;
            ticks.push({
                major: index % divisions === 0,
                time
            });
        }
        return ticks;
    }

    handleSettingsKeyDown (event) {
        if (event.key === 'Enter' && isModifierPressed(event)) {
            event.preventDefault();
            event.stopPropagation();
            if (!this.state.timeline.recording && !this.state.exporting) this.handleExport();
            return;
        }
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.endTimeInput();
        this.setState({settingsOpen: false});
    }

    handleShortcutsKeyDown (event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.setState({shortcutsOpen: false});
    }

    handleToggleShortcuts () {
        this.setState(state => ({
            settingsOpen: state.shortcutsOpen ? state.settingsOpen : false,
            shortcutsOpen: !state.shortcutsOpen
        }));
    }

    handleToggleSettings () {
        if (this.state.settingsOpen) this.endTimeInput();
        this.setState(state => {
            if (state.settingsOpen) return {settingsOpen: false};
            return {
                draft: Object.assign({}, state.timeline),
                settingsOpen: true,
                shortcutsOpen: false
            };
        });
    }

    handleDraftChange (event) {
        const property = event.target.name;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        const presets = {
            'preview-720': {framerate: 24, height: 720, width: 1280},
            'final-1080': {framerate: 30, height: 1080, width: 1920},
            'final-4k': {framerate: 30, height: 2160, width: 3840}
        };
        this.setState(state => ({
            draft: Object.assign({}, state.draft, {[property]: value}, property === 'preset' ? presets[value] : null)
        }));
        if (this.timeInputSession && property === this.timeInputName) this.timeInputSession.preview(value);
    }

    // Range start and end preview on the timeline while they are edited, like block time values.
    handleTimeInputFocus (event) {
        const name = event.target.name;
        this.endTimeInput();
        this.timeInputName = name;
        this.timeInputSession = beginTimelineTimeInput(this.manager, {
            read: () => String(this.state.draft ? this.state.draft[name] : ''),
            write: text => {
                if (this.unmounted || !this.state.draft) return;
                this.setState(state => ({draft: Object.assign({}, state.draft, {[name]: text})}));
            }
        });
    }

    handleTimeInputBlur () {
        this.endTimeInput();
    }

    handleTimeInputKeyDown (event) {
        if (event.key !== 'Enter' || isModifierPressed(event)) return;
        event.preventDefault();
        event.target.blur();
    }

    endTimeInput () {
        if (this.timeInputSession) this.timeInputSession.end();
        this.timeInputSession = null;
        this.timeInputName = null;
    }

    handleSaveSettings () {
        const draft = this.state.draft;
        this.manager.updateTimelineSettings({
            duration: Number(draft.duration),
            exportFormat: draft.exportFormat,
            framerate: Number(draft.framerate),
            height: Number(draft.height),
            rangeEnd: Number(draft.rangeEnd),
            rangeStart: Number(draft.rangeStart),
            reuseFrames: draft.reuseFrames,
            width: Number(draft.width)
        });
        this.endTimeInput();
        this.setState({settingsOpen: false});
    }

    handleExport () {
        const settings = this.state.draft || this.state.timeline;
        this.manager.updateTimelineSettings({
            duration: Number(settings.duration),
            exportFormat: settings.exportFormat,
            framerate: Number(settings.framerate),
            height: Number(settings.height),
            rangeEnd: Number(settings.rangeEnd),
            rangeStart: Number(settings.rangeStart),
            reuseFrames: settings.reuseFrames,
            width: Number(settings.width)
        });
        this.setState({exportError: '', exporting: true});
        const finish = error => {
            if (!this.unmounted) {
                this.setState({
                    exportError: error && error.message ? error.message : '',
                    exporting: false
                });
            }
        };
        const singleFrame = settings.exportFormat === 'png-frame';
        return this.manager.renderAndExportTimeline({
            end: singleFrame ? this.state.timeline.currentTime : Number(settings.rangeEnd),
            format: settings.exportFormat,
            reuseFrames: settings.reuseFrames === true,
            start: singleFrame ? this.state.timeline.currentTime : Number(settings.rangeStart)
        }).then(() => finish(), finish);
    }

    renderShortcuts () {
        if (!this.state.shortcutsOpen) return null;
        return (
            <div
                aria-label="Keyboard shortcuts"
                className={classNames(styles.settingsPanel, styles.shortcutsPanel)}
                role="dialog"
                onKeyDown={this.handleShortcutsKeyDown}
            >
                <div className={styles.settingsHeading}>
                    <div>
                        <strong>{'Keyboard shortcuts'}</strong>
                        <span>{'Timeline keys work when no text field is focused.'}</span>
                    </div>
                    <button
                        aria-label="Close keyboard shortcuts"
                        className={styles.closeButton}
                        type="button"
                        title="Close (Esc)"
                        onClick={this.handleToggleShortcuts}
                    ><CloseIcon /></button>
                </div>
                <div className={styles.shortcutGroups}>
                    {getShortcutGroups().map(group => (
                        <section
                            className={styles.shortcutGroup}
                            key={group.title}
                        >
                            <h3>{group.title}</h3>
                            <dl>
                                {group.items.map(item => (
                                    <div
                                        className={styles.shortcutRow}
                                        key={`${item.keys.join(' ')} ${item.label}`}
                                    >
                                        <dt>{item.label}</dt>
                                        <dd>
                                            {item.keys.map(keyLabel => (
                                                <kbd key={keyLabel}>{keyLabel}</kbd>
                                            ))}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    ))}
                </div>
            </div>
        );
    }

    renderSettings () {
        if (!this.state.settingsOpen || !this.state.draft) return null;
        return (
            <div
                aria-label="Rendering settings"
                className={styles.settingsPanel}
                role="dialog"
                onKeyDown={this.handleSettingsKeyDown}
            >
                <div className={styles.settingsHeading}>
                    <div>
                        <strong>{'Rendering settings'}</strong>
                        <span>
                            {'The stage stays at '}
                            {this.props.customStageSize.width}{'×'}{this.props.customStageSize.height}
                            {'; output size only changes image detail.'}
                        </span>
                    </div>
                    <button
                        aria-label="Close rendering settings"
                        className={styles.closeButton}
                        type="button"
                        title="Close (Esc)"
                        onClick={this.handleToggleSettings}
                    ><CloseIcon /></button>
                </div>
                <div className={styles.settingsGrid}>
                    <label>
                        <span>{'Render preset'}</span>
                        <select
                            name="preset"
                            value={this.state.draft.preset || 'custom'}
                            onChange={this.handleDraftChange}
                        >
                            <option value="custom">{'Custom'}</option>
                            <option value="preview-720">{'Preview · 720p / 24'}</option>
                            <option value="final-1080">{'Final · 1080p / 30'}</option>
                            <option value="final-4k">{'Final · 4K / 30'}</option>
                        </select>
                    </label>
                    <label>
                        <span>{'Export format'}</span>
                        <select
                            name="exportFormat"
                            value={this.state.draft.exportFormat || 'mp4'}
                            onChange={this.handleDraftChange}
                        >
                            <option value="mp4">{'MP4 video'}</option>
                            <option value="webm">{'Transparent WebM'}</option>
                            <option value="png-sequence">{'PNG sequence (.zip)'}</option>
                            <option value="png-frame">{'Current frame PNG'}</option>
                            <option value="audio-wav">{'Audio only (WAV)'}</option>
                        </select>
                    </label>
                    <label>
                        <span>{'Output width'}</span>
                        <input
                            max="4096"
                            min="1"
                            name="width"
                            type="number"
                            value={this.state.draft.width}
                            onChange={this.handleDraftChange}
                        />
                    </label>
                    <label>
                        <span>{'Output height'}</span>
                        <input
                            max="4096"
                            min="1"
                            name="height"
                            type="number"
                            value={this.state.draft.height}
                            onChange={this.handleDraftChange}
                        />
                    </label>
                    <label>
                        <span>{'Frame rate'}</span>
                        <input
                            max="120"
                            min="1"
                            name="framerate"
                            step="1"
                            type="number"
                            value={this.state.draft.framerate}
                            onChange={this.handleDraftChange}
                        />
                    </label>
                    <label>
                        <span>{'Max time (sec)'}</span>
                        <input
                            max="3600"
                            min="0.1"
                            name="duration"
                            step="0.1"
                            type="number"
                            value={this.state.draft.duration}
                            onChange={this.handleDraftChange}
                        />
                    </label>
                    <label>
                        <span>{'Range start (sec)'}</span>
                        <input
                            max={this.state.draft.duration}
                            min="0"
                            name="rangeStart"
                            step="0.01"
                            type="number"
                            value={this.state.draft.rangeStart}
                            onBlur={this.handleTimeInputBlur}
                            onChange={this.handleDraftChange}
                            onFocus={this.handleTimeInputFocus}
                            onKeyDown={this.handleTimeInputKeyDown}
                        />
                    </label>
                    <label>
                        <span>{'Range end (sec)'}</span>
                        <input
                            max={this.state.draft.duration}
                            min={this.state.draft.rangeStart}
                            name="rangeEnd"
                            step="0.01"
                            type="number"
                            value={this.state.draft.rangeEnd}
                            onBlur={this.handleTimeInputBlur}
                            onChange={this.handleDraftChange}
                            onFocus={this.handleTimeInputFocus}
                            onKeyDown={this.handleTimeInputKeyDown}
                        />
                    </label>
                    <label className={styles.checkboxLabel}>
                        <input
                            checked={this.state.draft.reuseFrames !== false}
                            name="reuseFrames"
                            type="checkbox"
                            onChange={this.handleDraftChange}
                        />
                        <span>{'Reuse unchanged frames and resume partial renders'}</span>
                    </label>
                </div>
                {this.state.exportError ? (
                    <p className={styles.exportError}>{this.state.exportError}</p>
                ) : null}
                <div className={styles.settingsActions}>
                    <button
                        className={styles.secondaryButton}
                        disabled={this.state.timeline.recording || this.state.exporting}
                        type="button"
                        onClick={this.handleSaveSettings}
                    >{'Apply'}</button>
                    <button
                        className={styles.primaryButton}
                        disabled={
                            this.state.timeline.recording ||
                            this.state.exporting
                        }
                        type="button"
                        onClick={this.handleExport}
                    >{this.state.timeline.recording && this.state.exporting ? 'Rendering…' :
                            (this.state.exporting ? 'Exporting…' :
                                (this.state.timeline.frameCount && this.state.draft.reuseFrames !== false ?
                                    'Resume / export' : 'Render / export'))}</button>
                </div>
            </div>
        );
    }

    // Volume wave of the sound blocks, drawn only for the visible part of a long timeline.
    renderWaveform (timelineWidth) {
        const waveform = this.state.waveform;
        if (!waveform) return null;
        const pixelsPerSecond = this.state.pixelsPerSecond;
        const left = Math.max(0, this.state.scrollLeft);
        const width = Math.max(0, Math.min(timelineWidth - left, this.state.viewportWidth || timelineWidth));
        const height = 40;
        const path = getWaveformPath(waveform, {
            height,
            pixelsPerSecond,
            start: left / pixelsPerSecond,
            step: 2,
            width
        });
        if (!path) return null;
        return (
            <svg
                aria-hidden="true"
                className={styles.waveform}
                height={height}
                style={{left: `${left}px`}}
                viewBox={`0 0 ${width} ${height}`}
                width={width}
            >
                <path d={path} />
            </svg>
        );
    }

    render () {
        const timeline = this.state.timeline;
        const timelineWidth = Math.max(
            timeline.duration * this.state.pixelsPerSecond,
            Math.max(1, this.state.viewportWidth - 2)
        );
        const rulerTicks = this.getRulerTicks();
        const keyframes = Array.isArray(timeline.keyframes) ? timeline.keyframes : [];
        const timelineCanvasHeight = 68;
        return (
            <section
                aria-label="Timeline"
                className={classNames(styles.timeline, {
                    [styles.isCompact]: this.state.viewportWidth > 0 &&
                        this.state.viewportWidth < COMPACT_TIMELINE_WIDTH
                })}
                ref={element => {
                    this.timelineElement = element;
                }}
            >
                {this.renderSettings()}
                {this.renderShortcuts()}
                <div className={styles.header}>
                    <div className={styles.headerLeading}>
                        <div
                            aria-label="Timeline playback"
                            className={styles.playbackControls}
                            data-movie-timeline-playback
                            role="group"
                        >
                            <button
                                aria-label={timeline.playing ? 'Pause' : 'Play'}
                                className={styles.playButton}
                                disabled={timeline.recording}
                                title={timeline.playing ? 'Pause (Space)' : 'Play (Space)'}
                                type="button"
                                onClick={this.handlePlayPause}
                            >{timeline.playing ? <PauseIcon /> : <PlayIcon />}</button>
                            <button
                                aria-label="Stop and return to start"
                                className={styles.stopButton}
                                title="Stop and return to start (Shift+Space)"
                                type="button"
                                onClick={this.handleStop}
                            ><span /></button>
                        </div>

                    </div>
                    <div className={styles.headerActions}>
                        <div
                            className={styles.addonControls}
                            data-movie-timeline-addons
                        />
                        <output
                            aria-live="off"
                            className={styles.timecode}
                        >
                            {formatTime(timeline.currentTime)}{' '}
                            <span>{'/ '}{formatTime(timeline.duration)}</span>
                        </output>
                        <button
                            aria-expanded={this.state.settingsOpen}
                            aria-label="Rendering settings"
                            className={classNames(styles.iconButton, {
                                [styles.isActive]: this.state.settingsOpen
                            })}
                            disabled={timeline.recording}
                            title={`Rendering settings (${withModifier('E')})`}
                            type="button"
                            onClick={this.handleToggleSettings}
                        ><GearIcon /></button>
                        <button
                            aria-expanded={this.state.shortcutsOpen}
                            aria-label="Keyboard shortcuts"
                            className={classNames(styles.iconButton, styles.shortcutsButton, {
                                [styles.isActive]: this.state.shortcutsOpen
                            })}
                            title="Keyboard shortcuts (?)"
                            type="button"
                            onClick={this.handleToggleShortcuts}
                        ><span aria-hidden="true">{'?'}</span></button>
                    </div>
                </div>
                <div className={styles.scrubber}>
                    <div
                        className={styles.timelineViewport}
                        onScroll={this.handleScroll}
                        onWheel={this.handleTimelineWheel}
                        ref={element => {
                            this.viewportElement = element;
                        }}
                    >
                        <div
                            className={styles.timelineCanvas}
                            style={{height: `${timelineCanvasHeight}px`, width: `${timelineWidth}px`}}
                        >
                            <div
                                aria-hidden="true"
                                className={styles.ruler}
                                onMouseDown={this.handleRulerMouseDown}
                            >
                                {rulerTicks.map(tick => (
                                    <span
                                        className={classNames(styles.rulerTick, {
                                            [styles.majorTick]: tick.major,
                                            [styles.originTick]: tick.time === 0
                                        })}
                                        key={tick.time}
                                        style={{left: `${tick.time * this.state.pixelsPerSecond}px`}}
                                    >
                                        {tick.major ? <span>{formatRulerTime(tick.time)}</span> : null}
                                    </span>
                                ))}
                            </div>
                            <div
                                aria-label="Timeline keyframes"
                                className={styles.keyframeMarkers}
                            >
                                {keyframes.map((time, index) => {
                                    const selected = this.state.selectedKeyframeTime !== null &&
                                        Math.abs(time - this.state.selectedKeyframeTime) <= 1e-9;
                                    const label = `Keyframe ${index + 1}, ${formatTime(time)}`;
                                    return (
                                        <button
                                            aria-label={label}
                                            aria-pressed={selected}
                                            className={classNames(styles.keyframeMarker, {
                                                [styles.atEndKeyframe]: time === timeline.duration,
                                                [styles.atOriginKeyframe]: time === 0,
                                                [styles.isSelectedKeyframe]: selected
                                            })}
                                            key={time}
                                            style={{left: `${time * this.state.pixelsPerSecond}px`}}
                                            title={[
                                                label,
                                                'Click to select and seek',
                                                '[ / ] jumps between keyframes'
                                            ].join(' · ')}
                                            type="button"
                                            value={time}
                                            onClick={this.handleKeyframeClick}
                                            onMouseDown={this.handleMarkerMouseDown}
                                        ><span><small>{index + 1}</small></span></button>
                                    );
                                })}
                            </div>
                            <div
                                aria-disabled={timeline.recording}
                                aria-label="Current timeline position"
                                aria-valuemax={timeline.duration}
                                aria-valuemin="0"
                                aria-valuenow={timeline.currentTime}
                                aria-valuetext={formatTime(timeline.currentTime)}
                                className={classNames(styles.timelineTrack, {
                                    [styles.isDisabled]: timeline.recording
                                })}
                                role="slider"
                                tabIndex={timeline.recording ? -1 : 0}
                                onMouseDown={this.handleRulerMouseDown}
                                ref={element => {
                                    this.scrubberElement = element;
                                }}
                            >
                                {this.renderWaveform(timelineWidth)}
                                {(this.state.simulationRanges || []).map(range => (
                                    <span
                                        aria-hidden="true"
                                        className={styles.simulationRange}
                                        key={range.start}
                                        style={{
                                            left: `${range.start * this.state.pixelsPerSecond}px`,
                                            width: `${Math.max(1, (range.end - range.start) *
                                                this.state.pixelsPerSecond)}px`
                                        }}
                                        title="Computed simulation"
                                    />
                                ))}
                                <span
                                    aria-hidden="true"
                                    className={styles.elapsedRange}
                                    style={{width: `${timeline.currentTime * this.state.pixelsPerSecond}px`}}
                                />
                            </div>
                            <div
                                aria-hidden="true"
                                className={classNames(styles.playhead, {
                                    [styles.atOrigin]: timeline.currentTime === 0,
                                    [styles.atEnd]: timeline.currentTime === timeline.duration
                                })}
                                style={{left: `${timeline.currentTime * this.state.pixelsPerSecond}px`}}
                            ><span /></div>
                        </div>
                    </div>
                </div>
                <div className={styles.transport}>
                    <div
                        aria-label="Keyframe controls"
                        className={styles.keyframeControls}
                        role="group"
                    >
                        <button
                            aria-label={`Add keyframe at ${formatTime(timeline.currentTime)}`}
                            disabled={timeline.recording}
                            title={`Add a keyframe at ${formatTime(timeline.currentTime)} (K)`}
                            type="button"
                            onClick={this.handleAddKeyframe}
                        ><KeyframeAddIcon /><span>{'Keyframe'}</span></button>
                        <button
                            aria-label="Delete selected keyframe"
                            disabled={timeline.recording || this.state.selectedKeyframeTime === null}
                            title="Delete the selected keyframe (Shift+K)"
                            type="button"
                            onClick={this.handleDeleteKeyframe}
                        ><KeyframeRemoveIcon /></button>
                    </div>
                    <span
                        aria-live="polite"
                        className={classNames(styles.status, {
                            [styles.isRecording]: timeline.recording
                        })}
                    >
                        {timeline.recording ? 'Rendering…' : null}
                    </span>
                    <div
                        aria-label="Timeline zoom"
                        className={styles.zoomControls}
                        role="group"
                    >
                        <button
                            aria-label="Zoom out timeline"
                            className={styles.zoomButton}
                            disabled={this.state.pixelsPerSecond <= MIN_PIXELS_PER_SECOND}
                            title="Zoom out (−)"
                            type="button"
                            onClick={this.handleZoomOut}
                        ><ZoomOutIcon /></button>
                        <button
                            aria-label="Zoom in timeline"
                            className={styles.zoomButton}
                            disabled={this.state.pixelsPerSecond >= MAX_PIXELS_PER_SECOND}
                            title="Zoom in (+)"
                            type="button"
                            onClick={this.handleZoomIn}
                        ><ZoomInIcon /></button>
                    </div>
                </div>
            </section>
        );
    }
}

Timeline.propTypes = {
    customStageSize: PropTypes.shape({
        height: PropTypes.number.isRequired,
        width: PropTypes.number.isRequired
    }).isRequired,
    framerate: PropTypes.number.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

export {Timeline};
export default Timeline;
