import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import {CloseIcon} from './icons.jsx';
import {getShortcutGroups} from './shortcuts';
import styles from './timeline.css';

const ShortcutsPanel = ({onClose, onKeyDown}) => (
    <div
        aria-label="Keyboard shortcuts"
        className={classNames(styles.settingsPanel, styles.shortcutsPanel)}
        role="dialog"
        onKeyDown={onKeyDown}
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
                onClick={onClose}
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

ShortcutsPanel.propTypes = {
    onClose: PropTypes.func.isRequired,
    onKeyDown: PropTypes.func.isRequired
};

export default ShortcutsPanel;
