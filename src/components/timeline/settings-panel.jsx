import PropTypes from 'prop-types';
import React from 'react';

import {CloseIcon} from './icons.jsx';
import styles from './timeline.css';

const PRESETS = {
    'preview-720': {framerate: 24, height: 720, width: 1280},
    'final-1080': {framerate: 30, height: 1080, width: 1920},
    'final-4k': {framerate: 30, height: 2160, width: 3840}
};

/**
 * The draft after one of the panel's fields was edited.
 * @param {object} draft Settings as the fields show them.
 * @param {string} name Name of the edited field.
 * @param {string|boolean} value Its new value.
 * @returns {object} The new draft.
 */
const editDraft = (draft, name, value) => {
    if (name === 'preset') return {...draft, ...PRESETS[value], preset: value};
    const preset = Object.prototype.hasOwnProperty.call(PRESETS['final-1080'], name) ? 'custom' : draft.preset;
    return {...draft, [name]: value, preset};
};

const getExportLabel = (draft, {exporting, frameCount, recording}) => {
    if (exporting) return recording ? 'Rendering…' : 'Exporting…';
    return frameCount && draft.reuseFrames !== false ? 'Resume / export' : 'Render / export';
};

const SettingsPanel = ({
    busy,
    draft,
    error,
    exportLabel,
    onApply,
    onChange,
    onClose,
    onExport,
    onKeyDown,
    onTimeInputBlur,
    panelRef,
    onTimeInputFocus,
    onTimeInputKeyDown,
    stageSize
}) => (
    <div
        aria-label="Rendering settings"
        className={styles.settingsPanel}
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
        onKeyDown={onKeyDown}
    >
        <div className={styles.settingsHeading}>
            <div>
                <strong>{'Rendering settings'}</strong>
                <span>
                    {'The stage stays at '}
                    {stageSize.width}{'×'}{stageSize.height}
                    {'; output size only changes image detail.'}
                </span>
            </div>
            <button
                aria-label="Close rendering settings"
                className={styles.closeButton}
                type="button"
                title="Close (Esc)"
                onClick={onClose}
            ><CloseIcon /></button>
        </div>
        <div className={styles.settingsGrid}>
            <label>
                <span>{'Render preset'}</span>
                <select
                    name="preset"
                    value={draft.preset || 'custom'}
                    onChange={onChange}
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
                    value={draft.exportFormat || 'mp4'}
                    onChange={onChange}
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
                    value={draft.width}
                    onChange={onChange}
                />
            </label>
            <label>
                <span>{'Output height'}</span>
                <input
                    max="4096"
                    min="1"
                    name="height"
                    type="number"
                    value={draft.height}
                    onChange={onChange}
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
                    value={draft.framerate}
                    onChange={onChange}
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
                    value={draft.duration}
                    onChange={onChange}
                />
            </label>
            <label>
                <span>{'Range start (sec)'}</span>
                <input
                    max={draft.duration}
                    min="0"
                    name="rangeStart"
                    step="0.01"
                    type="number"
                    value={draft.rangeStart}
                    onBlur={onTimeInputBlur}
                    onChange={onChange}
                    onFocus={onTimeInputFocus}
                    onKeyDown={onTimeInputKeyDown}
                />
            </label>
            <label>
                <span>{'Range end (sec)'}</span>
                <input
                    max={draft.duration}
                    min={draft.rangeStart}
                    name="rangeEnd"
                    step="0.01"
                    type="number"
                    value={draft.rangeEnd}
                    onBlur={onTimeInputBlur}
                    onChange={onChange}
                    onFocus={onTimeInputFocus}
                    onKeyDown={onTimeInputKeyDown}
                />
            </label>
            <label className={styles.checkboxLabel}>
                <input
                    checked={draft.reuseFrames !== false}
                    name="reuseFrames"
                    type="checkbox"
                    onChange={onChange}
                />
                <span>{'Reuse unchanged frames and resume partial renders'}</span>
            </label>
        </div>
        {error ? (
            <p className={styles.exportError}>{error}</p>
        ) : null}
        <div className={styles.settingsActions}>
            <button
                className={styles.secondaryButton}
                disabled={busy}
                type="button"
                onClick={onApply}
            >{'Apply'}</button>
            <button
                className={styles.primaryButton}
                disabled={busy}
                type="button"
                onClick={onExport}
            >{exportLabel}</button>
        </div>
    </div>
);

SettingsPanel.propTypes = {
    busy: PropTypes.bool,
    // The fields hold what was typed, so numbers can be strings here.
    draft: PropTypes.objectOf(PropTypes.any).isRequired,
    error: PropTypes.string,
    exportLabel: PropTypes.string.isRequired,
    onApply: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onExport: PropTypes.func.isRequired,
    onKeyDown: PropTypes.func.isRequired,
    onTimeInputBlur: PropTypes.func.isRequired,
    onTimeInputFocus: PropTypes.func.isRequired,
    onTimeInputKeyDown: PropTypes.func.isRequired,
    panelRef: PropTypes.func,
    stageSize: PropTypes.shape({
        height: PropTypes.number.isRequired,
        width: PropTypes.number.isRequired
    }).isRequired
};

export {editDraft, getExportLabel};
export default SettingsPanel;
