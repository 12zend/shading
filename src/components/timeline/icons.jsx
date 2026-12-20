import React from 'react';

const PlayIcon = () => (
    <svg
        aria-hidden="true"
        fill="none"
        viewBox="0 0 24 24"
    >
        <path
            d="m8.5 5.5 10 6.5-10 6.5v-13Z"
            fill="currentColor"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.5"
        />
    </svg>
);

const PauseIcon = () => (
    <svg
        aria-hidden="true"
        fill="none"
        viewBox="0 0 24 24"
    >
        <rect
            fill="currentColor"
            height="13"
            rx="1"
            width="3.5"
            x="6.5"
            y="5.5"
        />
        <rect
            fill="currentColor"
            height="13"
            rx="1"
            width="3.5"
            x="14"
            y="5.5"
        />
    </svg>
);

const ZoomInIcon = () => (
    <svg
        aria-hidden="true"
        fill="none"
        viewBox="0 0 24 24"
    >
        <circle
            cx="10.5"
            cy="10.5"
            r="5.5"
            stroke="currentColor"
            strokeWidth="1.8"
        />
        <path
            d="M14.5 14.5 20 20M10.5 8v5M8 10.5h5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
        />
    </svg>
);

const ZoomOutIcon = () => (
    <svg
        aria-hidden="true"
        fill="none"
        viewBox="0 0 24 24"
    >
        <circle
            cx="10.5"
            cy="10.5"
            r="5.5"
            stroke="currentColor"
            strokeWidth="1.8"
        />
        <path
            d="M14.5 14.5 20 20M8 10.5h5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
        />
    </svg>
);

const CloseIcon = () => (
    <svg
        aria-hidden="true"
        fill="none"
        viewBox="0 0 24 24"
    >
        <path
            d="M6 6l12 12M18 6 6 18"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
        />
    </svg>
);

const KeyframeAddIcon = () => (
    <svg
        aria-hidden="true"
        fill="none"
        viewBox="0 0 24 24"
    >
        <path
            d="m10 4.5 5.5 5.5-5.5 5.5L4.5 10 10 4.5Z"
            fill="currentColor"
        />
        <path
            d="M18 14v6M15 17h6"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
        />
    </svg>
);

const KeyframeRemoveIcon = () => (
    <svg
        aria-hidden="true"
        fill="none"
        viewBox="0 0 24 24"
    >
        <path
            d="m10 4.5 5.5 5.5-5.5 5.5L4.5 10 10 4.5Z"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.6"
        />
        <path
            d="M15 17h6"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
        />
    </svg>
);

export {
    CloseIcon,
    KeyframeAddIcon,
    KeyframeRemoveIcon,
    PauseIcon,
    PlayIcon,
    ZoomInIcon,
    ZoomOutIcon
};
