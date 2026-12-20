import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';
import VM from 'scratch-vm';

import installMovieAssetManager from '../../../scratch-vm/src/lib/movie-asset-manager';
import {beginTimelineTimeInput} from '../../lib/timeline-time-input';
import {closeRenderSettings, openRenderSettings} from '../../reducers/modals';

import {getShortcutKey, isModifierPressed} from './shortcuts';
import SettingsPanel, {editDraft, getExportLabel} from './settings-panel.jsx';

/**
 * The rendering settings dialog, opened from the menu bar's Render button or with Mod+E. It stays mounted while
 * closed so an export it started keeps its state and the shortcut works from anywhere in the editor.
 */
class RenderSettings extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            draft: null,
            exporting: false,
            exportError: '',
            timeline: {
                currentTime: 0,
                duration: 10,
                frameCount: 0,
                framerate: props.framerate,
                height: props.customStageSize.height,
                recording: false,
                width: props.customStageSize.width
            }
        };
        this.handleTimelineChanged = this.handleTimelineChanged.bind(this);
        this.handleRenderingFramesChanged = this.handleRenderingFramesChanged.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handlePanelKeyDown = this.handlePanelKeyDown.bind(this);
        this.handleClose = this.handleClose.bind(this);
        this.handleDraftChange = this.handleDraftChange.bind(this);
        this.handleTimeInputBlur = this.handleTimeInputBlur.bind(this);
        this.handleTimeInputFocus = this.handleTimeInputFocus.bind(this);
        this.handleTimeInputKeyDown = this.handleTimeInputKeyDown.bind(this);
        this.handleApply = this.handleApply.bind(this);
        this.handleExport = this.handleExport.bind(this);
        this.setPanelElement = this.setPanelElement.bind(this);
    }

    componentDidMount () {
        this.unmounted = false;
        this.manager = installMovieAssetManager(this.props.vm);
        this.manager.on('timelineChanged', this.handleTimelineChanged);
        this.manager.on('renderingFramesChanged', this.handleRenderingFramesChanged);
        this.handleTimelineChanged(this.manager.getTimelineState());
        document.addEventListener('keydown', this.handleKeyDown);
        if (this.props.open) this.openDraft();
    }

    componentDidUpdate (prevProps) {
        if (this.props.open && !prevProps.open) this.openDraft();
        if (!this.props.open && prevProps.open) this.endTimeInput();
    }

    componentWillUnmount () {
        this.unmounted = true;
        this.endTimeInput();
        document.removeEventListener('keydown', this.handleKeyDown);
        if (!this.manager) return;
        this.manager.removeListener('timelineChanged', this.handleTimelineChanged);
        this.manager.removeListener('renderingFramesChanged', this.handleRenderingFramesChanged);
    }

    // Focus moves into the dialog as it opens, so Esc and Mod+Enter work without clicking it first.
    setPanelElement (element) {
        if (element && element !== this.panelElement && typeof element.focus === 'function') element.focus();
        this.panelElement = element;
    }

    // Every opening starts from the timeline's current settings; edits that were not applied are dropped.
    openDraft () {
        this.setState(state => ({draft: Object.assign({}, state.timeline)}));
    }

    handleTimelineChanged (timeline) {
        this.setState({timeline});
    }

    handleRenderingFramesChanged (frameCount) {
        this.setState(state => ({
            timeline: Object.assign({}, state.timeline, {frameCount})
        }));
    }

    handleKeyDown (event) {
        if (event.altKey || event.shiftKey || !isModifierPressed(event) || getShortcutKey(event) !== 'e') return;
        event.preventDefault();
        if (this.props.open) {
            this.props.onClose();
        } else if (!this.state.timeline.recording) {
            this.props.onOpen();
        }
    }

    handlePanelKeyDown (event) {
        if (event.key === 'Enter' && isModifierPressed(event)) {
            event.preventDefault();
            event.stopPropagation();
            if (!this.state.timeline.recording && !this.state.exporting) this.handleExport();
            return;
        }
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.handleClose();
    }

    handleClose () {
        this.endTimeInput();
        this.props.onClose();
    }

    handleDraftChange (event) {
        const property = event.target.name;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.setState(state => ({draft: editDraft(state.draft, property, value)}));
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

    applySettings (settings) {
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
    }

    handleApply () {
        this.applySettings(this.state.draft);
        this.handleClose();
    }

    handleExport () {
        const settings = this.state.draft || this.state.timeline;
        this.applySettings(settings);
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

    render () {
        if (!this.props.open || !this.state.draft) return null;
        const timeline = this.state.timeline;
        return (
            <SettingsPanel
                busy={timeline.recording || this.state.exporting}
                draft={this.state.draft}
                error={this.state.exportError}
                exportLabel={getExportLabel(this.state.draft, {
                    exporting: this.state.exporting,
                    frameCount: timeline.frameCount,
                    recording: timeline.recording
                })}
                stageSize={this.props.customStageSize}
                onApply={this.handleApply}
                onChange={this.handleDraftChange}
                onClose={this.handleClose}
                onExport={this.handleExport}
                onKeyDown={this.handlePanelKeyDown}
                onTimeInputBlur={this.handleTimeInputBlur}
                onTimeInputFocus={this.handleTimeInputFocus}
                onTimeInputKeyDown={this.handleTimeInputKeyDown}
                panelRef={this.setPanelElement}
            />
        );
    }
}

RenderSettings.propTypes = {
    customStageSize: PropTypes.shape({
        height: PropTypes.number.isRequired,
        width: PropTypes.number.isRequired
    }).isRequired,
    framerate: PropTypes.number.isRequired,
    onClose: PropTypes.func.isRequired,
    onOpen: PropTypes.func.isRequired,
    open: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    customStageSize: state.scratchGui.customStageSize,
    framerate: state.scratchGui.tw.framerate,
    open: state.scratchGui.modals.renderSettings,
    vm: state.scratchGui.vm
});

const mapDispatchToProps = dispatch => ({
    onClose: () => dispatch(closeRenderSettings()),
    onOpen: () => dispatch(openRenderSettings())
});

export {RenderSettings};
export default connect(mapStateToProps, mapDispatchToProps)(RenderSettings);
