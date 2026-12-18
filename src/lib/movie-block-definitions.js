// ScratchBlocks definitions of the blocks Shading adds to the built-in categories. Objects blocks are in
// object-blocks-ui.js.

const EASING_TYPES = [
    'PowerIn', 'PowerOut', 'PowerInOut',
    'CircIn', 'CircOut', 'CircInOut',
    'ExpoIn', 'ExpoOut', 'ExpoInOut'
];
const ROTATION_ORDERS = ['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'];

const sameLabels = values => values.map(value => [value, value]);
const dropdown = (name, options) => ({type: 'field_dropdown', name, options});

/**
 * @param {object} ScratchBlocks scratch-blocks.
 * @param {function(string, string): string} translate Picks the English or the Japanese text.
 */
const installMovieBlockDefinitions = (ScratchBlocks, translate) => {
    /**
     * Define blocks of one category.
     * @param {string} category Key of ScratchBlocks.Categories.
     * @param {string} colours Colour extension.
     * @param {string} shape Shape extension.
     * @param {object} blocks {opcode: [message, ...args]}. An argument is the name of a value input, or a whole
     * ScratchBlocks argument such as a dropdown.
     */
    const define = (category, colours, shape, blocks) => {
        for (const opcode of Object.keys(blocks)) {
            const [message, ...args] = blocks[opcode];
            ScratchBlocks.Blocks[opcode] = {
                init: function () {
                    this.jsonInit({
                        message0: message,
                        args0: args.map(arg => (typeof arg === 'string' ? {type: 'input_value', name: arg} : arg)),
                        category: ScratchBlocks.Categories[category],
                        extensions: [colours, shape]
                    });
                }
            };
        }
    };

    define('event', 'colours_event', 'shape_hat', {
        event_initialize: [translate('initialize', '初期化する')],
        event_renderframe: [translate('render frame', 'フレームを描画する')]
    });

    define('sensing', 'colours_sensing', 'shape_statement', {
        sensing_settimeroffsetto: ['set timer offset to %1', 'OFFSET']
    });

    define('operators', 'colours_operators', 'output_number', {
        operator_easing: [
            'easing type: %1 value: %2 ~ %3 time: %4 ~ %5 power: %6 speed: %7',
            dropdown('TYPE', sameLabels(EASING_TYPES)), 'V0', 'V1', 'T0', 'T1', 'POWER', 'SPEED'
        ],
        operator_power: ['%1 ^ %2', 'NUM1', 'NUM2']
    });
    define('operators', 'colours_operators', 'output_boolean', {
        operator_le: ['%1 ≤ %2', 'OPERAND1', 'OPERAND2'],
        operator_ge: ['%1 ≥ %2', 'OPERAND1', 'OPERAND2']
    });
    define('operators', 'colours_operators', 'output_string', {
        operator_letters_of: [
            translate('letters %1 to %2 of %3', '%3 の %1 番目から %2 番目の文字'), 'FROM', 'TO', 'STRING'
        ]
    });

    const rotationOrder = dropdown('ORDER', sameLabels(ROTATION_ORDERS));
    define('motion', 'colours_motion', 'shape_statement', {
        motion_gotoxyz: [translate('go to x: %1 y: %2 z: %3', 'x: %1 y: %2 z: %3 に移動する'), 'X', 'Y', 'Z'],
        motion_gotoxyz_nocamera: [
            translate('go to (not camera) x: %1 y: %2 z: %3', '(カメラを除く) x: %1 y: %2 z: %3 に移動する'),
            'X', 'Y', 'Z'
        ],
        motion_setrotation: [
            translate('set rotation x: %1 y: %2 z: %3', '向きを x: %1 y: %2 z: %3 にする'), 'X', 'Y', 'Z'
        ],
        motion_setscale: [
            translate('set scale to x: %1 y: %2 z: %3', '大きさを x: %1 y: %2 z: %3 にする'), 'X', 'Y', 'Z'
        ],
        motion_changerotationby: [
            translate('change rotation by x: %1 y: %2 z: %3', '向きを x: %1 y: %2 z: %3 ずつ変える'), 'X', 'Y', 'Z'
        ],
        motion_setrotationorder: [translate('set rotation order to %1', '回転順を %1 にする'), rotationOrder],
        motion_changezby: [translate('change z by %1', 'zを %1 ずつ変える'), 'DZ'],
        motion_setz: [translate('set z to %1', 'zを %1 にする'), 'Z'],
        motion_setcamerato: [
            translate('set camera to x: %1 y: %2 z: %3', 'カメラを x: %1 y: %2 z: %3 にする'), 'X', 'Y', 'Z'
        ],
        motion_setcamerarotation: [
            translate('set camera rotation to x: %1 y: %2 z: %3', 'カメラの向きを x: %1 y: %2 z: %3 にする'),
            'X', 'Y', 'Z'
        ],
        motion_changecamerarotationby: [
            translate('change camera rotation by x: %1 y: %2 z: %3', 'カメラの向きを x: %1 y: %2 z: %3 ずつ変える'),
            'X', 'Y', 'Z'
        ],
        motion_setcamerarotationorder: [
            translate('set camera rotation order to %1', 'カメラの回転順を %1 にする'), rotationOrder
        ],
        // Like the other camera blocks this sets a state: later draws are seen through the camera, or through the
        // default view while it is off.
        motion_setcameraenabled: [
            translate('camera %1', 'カメラ %1'),
            dropdown('STATE', [[translate('on', 'オン'), 'on'], [translate('off', 'オフ'), 'off']])
        ],
        motion_setfov: [translate('set FOV to %1', '画角を %1 にする'), 'FOV'],
        motion_lookat: [
            translate(
                'look at x: %1 y: %2 z: %3 from camera x: %4 y: %5 z: %6',
                'x: %1 y: %2 z: %3 を カメラ x: %4 y: %5 z: %6 から見る'
            ),
            'X', 'Y', 'Z', 'CAMERAX', 'CAMERAY', 'CAMERAZ'
        ]
    });
    for (const axis of ['x', 'y', 'z']) {
        define('motion', 'colours_motion', 'shape_statement', {
            [`motion_setcamera${axis}`]: [
                translate(`set camera ${axis} to %1`, `カメラの${axis}を %1 にする`), axis.toUpperCase()
            ],
            [`motion_changecamera${axis}by`]: [
                translate(`change camera ${axis} by %1`, `カメラの${axis}を %1 ずつ変える`), axis.toUpperCase()
            ]
        });
    }
    define('motion', 'colours_motion', 'output_number', {
        motion_zposition: [translate('z position', 'z座標')],
        motion_rotationx: [translate('rotation x', '向きx')],
        motion_rotationy: [translate('rotation y', '向きy')],
        motion_rotationz: [translate('rotation z', '向きz')],
        motion_camerax: [translate('camera x', 'カメラのx座標')],
        motion_cameray: [translate('camera y', 'カメラのy座標')],
        motion_cameraz: [translate('camera z', 'カメラのz座標')],
        motion_camerarotationx: [translate('camera rotation x', 'カメラの向きx')],
        motion_camerarotationy: [translate('camera rotation y', 'カメラの向きy')],
        motion_camerarotationz: [translate('camera rotation z', 'カメラの向きz')],
        motion_fov: [translate('FOV', '画角')],
        motion_focallength: [translate('focal length', '焦点距離')]
    });
    define('motion', 'colours_motion', 'output_string', {
        motion_rotationorder: [translate('rotation order', '回転順')],
        motion_camerarotationorder: [translate('camera rotation order', 'カメラの回転順')]
    });
};

export default installMovieBlockDefinitions;
