import ArgumentType from '../extension-support/argument-type';
import BlockType from '../extension-support/block-type';

import {ANIMATION_EASING_TYPES} from './movie-easing';
import {LOCAL_TIME_MODES} from './object-animation';

// How the Objects (`layer`) blocks look: opcodes, texts, arguments and menus. object-blocks.js runs them.
// Saved projects hold the opcodes, argument names and menu values, so those never change.

const SHAPE_TYPES = ['polygon', 'star', 'curved star', 'flower'];
const BLEND_MODES = ['normal', 'add', 'mul', 'screen', 'overlay', 'darken', 'lighten', 'color dodge'];
const MATTE_MODES = ['alpha', 'luma', 'alpha inverted', 'luma inverted'];
const VECTOR_COMPONENTS = ['x', 'y', 'z'];
const TIME_LOOP_MODES = ['loop', 'ping-pong'];
const ECHO_MODES = ['composite in back', 'composite in front', 'add', 'max'];

const numberArgument = defaultValue => ({type: ArgumentType.NUMBER, defaultValue});

const POSITION_ARGUMENTS = {PX: numberArgument(0), PY: numberArgument(0), PZ: numberArgument(480)};
const ROTATION_ARGUMENTS = {RX: numberArgument(0), RY: numberArgument(0), RZ: numberArgument(0)};
const SCALE_ARGUMENTS = {SX: numberArgument(1), SY: numberArgument(1), SZ: numberArgument(1)};
const TIME_RANGE_ARGUMENTS = {T1: numberArgument(0), T2: numberArgument(Infinity)};

/**
 * @param {function(string, string): string} translate picks the English or Japanese text.
 * @returns {Array<object>} blocks in the getInfo() format.
 */
const getObjectBlockDefinitions = translate => [
    {
        opcode: 'clear',
        blockType: BlockType.COMMAND,
        text: translate('erase all', 'すべて消す')
    },
    {
        opcode: 'drawSprite',
        blockType: BlockType.COMMAND,
        text: translate('draw current sprite', '現在のスプライトを描画')
    },
    {
        opcode: 'draw',
        blockType: BlockType.COMMAND,
        text: translate('layer [ASSET]', 'レイヤー [ASSET]'),
        arguments: {
            SOURCE: {type: ArgumentType.STRING, defaultValue: 'costume'},
            ASSET: {type: ArgumentType.STRING, defaultValue: ''},
            TEXT: {type: ArgumentType.STRING, defaultValue: 'Hello!'},
            ITALIC: numberArgument(0),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#000000'},
            VIDEO_MODE: {type: ArgumentType.STRING, defaultValue: 'sequence'},
            FRAME: numberArgument(1),
            SPEED: numberArgument(1),
            VOLUME: numberArgument(100),
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            SIZE: numberArgument(100),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'shape',
        blockType: BlockType.COMMAND,
        text: translate(
            `shape [SHAPE] n: [N] ratio: [RATIO] position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] width: [WIDTH] height: [HEIGHT] time: [T1] ~ [T2] ' +
                    'color: [COLOR] opacity: [OPACITY] %',
            `形状 [SHAPE] n: [N] ratio: [RATIO] position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] width: [WIDTH] height: [HEIGHT] time: [T1] ~ [T2] ' +
                    'color: [COLOR] opacity: [OPACITY] %'
        ),
        arguments: {
            SHAPE: {type: ArgumentType.STRING, menu: 'shapeType', defaultValue: 'polygon'},
            N: numberArgument(6),
            RATIO: numberArgument(0.5),
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            INNER: numberArgument(50),
            OUTER: numberArgument(100),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'arc',
        blockType: BlockType.COMMAND,
        text: translate(
            `arc position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %',
            `円弧 position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'radius: [INNER] [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %'
        ),
        arguments: {
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            INNER: numberArgument(50),
            OUTER: numberArgument(100),
            START: numberArgument(0),
            END: numberArgument(360),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'circularSegment',
        blockType: BlockType.COMMAND,
        text: translate(
            `circular segment position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'size: [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %',
            `弓形 position x: [PX] y: [PY] z: [PZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ] ' +
                    'size: [OUTER] angle: [START] [END] width: [WIDTH] height: [HEIGHT] ' +
                    'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %'
        ),
        arguments: {
            ...POSITION_ARGUMENTS,
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS,
            OUTER: numberArgument(100),
            START: numberArgument(0),
            END: numberArgument(360),
            WIDTH: numberArgument(100),
            HEIGHT: numberArgument(100),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'line',
        blockType: BlockType.COMMAND,
        text: 'line position1 x: [P1X] y: [P1Y] z: [P1Z] ' +
                'position2 x: [P2X] y: [P2Y] z: [P2Z] thickness: [THICKNESS] ' +
                'time: [T1] ~ [T2] color: [COLOR] opacity: [OPACITY] %',
        arguments: {
            P1X: numberArgument(0),
            P1Y: numberArgument(0),
            P1Z: numberArgument(480),
            P2X: numberArgument(100),
            P2Y: numberArgument(100),
            P2Z: numberArgument(480),
            THICKNESS: numberArgument(5),
            COLOR: {type: ArgumentType.COLOR, defaultValue: '#ffffff'},
            OPACITY: numberArgument(100),
            ...TIME_RANGE_ARGUMENTS
        }
    },
    {
        opcode: 'grouping',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('grouping', 'グループ化')
    },
    {
        opcode: 'scene',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('scene', 'シーン')
    },
    {
        opcode: 'bake',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('bake', 'ベイク')
    },
    {
        opcode: 'group',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'group'
    },
    {
        opcode: 'simulation',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'stateful simulation [NAME]',
        arguments: {
            NAME: {type: ArgumentType.STRING, defaultValue: 'simulation'}
        }
    },
    {
        opcode: 'transform',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            `transform position x: [PX] y: [PY] z: [PZ] anchor x: [AX] y: [AY] z: [AZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ]',
            `移動 position x: [PX] y: [PY] z: [PZ] anchor x: [AX] y: [AY] z: [AZ] ` +
                    'rotation x: [RX] y: [RY] z: [RZ] scale x: [SX] y: [SY] z: [SZ]'
        ),
        arguments: {
            PX: numberArgument(0),
            PY: numberArgument(0),
            PZ: numberArgument(0),
            AX: numberArgument(0),
            AY: numberArgument(0),
            AZ: numberArgument(0),
            ...ROTATION_ARGUMENTS,
            ...SCALE_ARGUMENTS
        }
    },
    {
        opcode: 'localTime',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate('time [MODE] [A] [B]', '時間 [MODE] [A] [B] で'),
        arguments: {
            MODE: {type: ArgumentType.STRING, menu: 'localTimeMode', defaultValue: 'posterize'},
            A: {type: ArgumentType.STRING, defaultValue: '12'},
            B: numberArgument(0)
        }
    },
    {
        opcode: 'motionBlur',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            'motion blur shutter angle [ANGLE] phase [PHASE] samples [SAMPLES]',
            'モーションブラー シャッター角 [ANGLE] 位相 [PHASE] サンプル [SAMPLES]'
        ),
        arguments: {ANGLE: numberArgument(180), PHASE: numberArgument(-90), SAMPLES: numberArgument(8)}
    },
    {
        opcode: 'echo',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            'echo count [COUNT] interval [INTERVAL] sec decay [DECAY] [MODE]',
            'エコー 回数 [COUNT] 間隔 [INTERVAL] 秒 減衰 [DECAY] 合成 [MODE]'
        ),
        arguments: {
            COUNT: numberArgument(4),
            INTERVAL: numberArgument(-0.05),
            DECAY: numberArgument(0.5),
            MODE: {type: ArgumentType.STRING, menu: 'echoMode', defaultValue: ECHO_MODES[0]}
        }
    },
    {
        opcode: 'composite',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: translate(
            'composite opacity: [OPACITY] % blend mode: [BLEND]',
            '合成 不透明度: [OPACITY] % ブレンド: [BLEND]'
        ),
        arguments: {
            OPACITY: numberArgument(100),
            BLEND: {type: ArgumentType.STRING, menu: 'blendMode', defaultValue: 'normal'}
        }
    },
    {
        opcode: 'matte',
        blockType: BlockType.CONDITIONAL,
        branchCount: 2,
        text: ['matte using [MODE] source', 'matte'],
        arguments: {
            MODE: {type: ArgumentType.STRING, menu: 'matteMode', defaultValue: 'alpha'}
        }
    },
    {
        opcode: 'renderPass',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'render to pass [NAME]',
        arguments: {
            NAME: {type: ArgumentType.STRING, defaultValue: 'pass'}
        }
    },
    {
        opcode: 'drawPass',
        blockType: BlockType.COMMAND,
        text: 'draw pass [NAME] opacity [OPACITY] % blend [BLEND]',
        arguments: {
            NAME: {type: ArgumentType.STRING, defaultValue: 'pass'},
            OPACITY: numberArgument(100),
            BLEND: {type: ArgumentType.STRING, menu: 'blendMode', defaultValue: 'normal'}
        }
    },
    {
        opcode: 'clearPass',
        blockType: BlockType.COMMAND,
        text: 'clear render pass [NAME]',
        arguments: {
            NAME: {type: ArgumentType.STRING, defaultValue: 'pass'}
        }
    },
    {
        opcode: 'repeat',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'repeat [COUNT] angle offset: [ANGLE] time offset: [TIME] sec',
        arguments: {
            COUNT: numberArgument(12),
            ANGLE: numberArgument(30),
            TIME: numberArgument(0.05)
        }
    },
    {
        opcode: 'timeOffset',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'time offset [TIME] sec',
        arguments: {
            TIME: numberArgument(0)
        }
    },
    {
        opcode: 'timeRange',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'time range [START] to [END] sec',
        arguments: {
            START: numberArgument(0),
            END: numberArgument(2)
        }
    },
    {
        opcode: 'timeScale',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'time speed [SCALE] x',
        arguments: {
            SCALE: numberArgument(0.5)
        }
    },
    {
        opcode: 'timeLoop',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'time [MODE] every [DURATION] sec',
        arguments: {
            MODE: {type: ArgumentType.STRING, menu: 'timeLoopMode', defaultValue: 'loop'},
            DURATION: numberArgument(2)
        }
    },
    {
        opcode: 'timeFreeze',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'freeze time at [TIME] sec',
        arguments: {
            TIME: numberArgument(0)
        }
    },
    {
        opcode: 'timeReverse',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'reverse time within [DURATION] sec',
        arguments: {
            DURATION: numberArgument(2)
        }
    },
    {
        opcode: 'timeRemap',
        blockType: BlockType.CONDITIONAL,
        branchCount: 1,
        text: 'remap time [MAP]',
        arguments: {
            MAP: {type: ArgumentType.STRING, defaultValue: '0:0; 1:0.8; 2:0.2'}
        }
    },
    {
        opcode: 'timelineTime',
        blockType: BlockType.REPORTER,
        text: 'timeline time'
    },
    {
        opcode: 'keyframeTime',
        blockType: BlockType.REPORTER,
        text: translate('keyframe [ID] time', 'キーフレームの [ID] 番目'),
        arguments: {
            ID: numberArgument(1)
        }
    },
    {
        opcode: 'leftKeyframeTime',
        blockType: BlockType.REPORTER,
        text: 'earlier time of keyframes [FIRST] and [SECOND]',
        arguments: {
            FIRST: numberArgument(1),
            SECOND: numberArgument(2)
        }
    },
    {
        opcode: 'animate',
        blockType: BlockType.REPORTER,
        text: 'animate [A] to [B] from [T1] sec to [T2] sec easing [EASING]',
        arguments: {
            A: numberArgument(0),
            B: numberArgument(100),
            T1: numberArgument(1),
            T2: numberArgument(2),
            EASING: {type: ArgumentType.STRING, menu: 'easing', defaultValue: 'ExpoOut'}
        }
    },
    {
        opcode: 'loopValue',
        blockType: BlockType.REPORTER,
        text: 'loop [A] to [B] every [DURATION] sec',
        arguments: {
            A: numberArgument(0),
            B: numberArgument(100),
            DURATION: numberArgument(2)
        }
    },
    {
        opcode: 'pingPongValue',
        blockType: BlockType.REPORTER,
        text: 'ping-pong [A] to [B] every [DURATION] sec',
        arguments: {
            A: numberArgument(0),
            B: numberArgument(100),
            DURATION: numberArgument(2)
        }
    },
    {
        opcode: 'wiggle',
        blockType: BlockType.REPORTER,
        text: 'wiggle frequency [FREQUENCY] amount [AMOUNT] seed [SEED]',
        arguments: {
            FREQUENCY: numberArgument(2),
            AMOUNT: numberArgument(20),
            SEED: numberArgument(1)
        }
    },
    {
        opcode: 'timeWithin',
        blockType: BlockType.BOOLEAN,
        text: translate('time within [T1] to [T2] sec', '[T1] から [T2] まで'),
        arguments: {
            T1: numberArgument(0),
            T2: numberArgument(1)
        }
    },
    {
        opcode: 'posterizeTime',
        blockType: BlockType.REPORTER,
        text: 'posterize time to [FPS] fps',
        arguments: {
            FPS: numberArgument(12)
        }
    },
    {
        opcode: 'interpolateColor',
        blockType: BlockType.REPORTER,
        text: 'interpolate color [A] to [B] from [T1] sec to [T2] sec easing [EASING]',
        arguments: {
            A: {type: ArgumentType.COLOR, defaultValue: '#ff3366'},
            B: {type: ArgumentType.COLOR, defaultValue: '#3366ff'},
            T1: numberArgument(0),
            T2: numberArgument(1),
            EASING: {type: ArgumentType.STRING, menu: 'easing', defaultValue: 'Linear'}
        }
    },
    {
        opcode: 'interpolateAngle',
        blockType: BlockType.REPORTER,
        text: 'interpolate angle [A] to [B] from [T1] sec to [T2] sec easing [EASING]',
        arguments: {
            A: numberArgument(0),
            B: numberArgument(360),
            T1: numberArgument(0),
            T2: numberArgument(1),
            EASING: {type: ArgumentType.STRING, menu: 'easing', defaultValue: 'Linear'}
        }
    },
    {
        opcode: 'interpolateVector',
        blockType: BlockType.REPORTER,
        text: 'interpolate vector [COMPONENT] from x: [X1] y: [Y1] z: [Z1] ' +
                'to x: [X2] y: [Y2] z: [Z2] from [T1] sec to [T2] sec easing [EASING]',
        arguments: {
            COMPONENT: {type: ArgumentType.STRING, menu: 'vectorComponent', defaultValue: 'x'},
            X1: numberArgument(0),
            Y1: numberArgument(0),
            Z1: numberArgument(0),
            X2: numberArgument(100),
            Y2: numberArgument(100),
            Z2: numberArgument(100),
            T1: numberArgument(0),
            T2: numberArgument(1),
            EASING: {type: ArgumentType.STRING, menu: 'easing', defaultValue: 'Linear'}
        }
    },
    {
        opcode: 'pass',
        blockType: BlockType.REPORTER,
        text: 'pass [POINTS] [COMPONENT] [TIME]',
        arguments: {
            POINTS: {
                type: ArgumentType.STRING,
                defaultValue: ''
            },
            COMPONENT: {type: ArgumentType.STRING, menu: 'pathComponent', defaultValue: 'x'},
            TIME: numberArgument(0)
        }
    },
    {
        opcode: 'numberCurve',
        blockType: BlockType.REPORTER,
        text: 'number curve [CURVE] at local time',
        arguments: {
            CURVE: {type: ArgumentType.STRING, defaultValue: '0:0; 0.4:120@ExpoOut; 1.2:90@BackOut; 2:100'}
        }
    },
    {
        opcode: 'colorCurve',
        blockType: BlockType.REPORTER,
        text: 'color curve [CURVE] at local time',
        arguments: {
            CURVE: {type: ArgumentType.STRING, defaultValue: '0:#ff3366; 1:#3366ff'}
        }
    },
    {
        opcode: 'angleCurve',
        blockType: BlockType.REPORTER,
        text: 'angle curve [CURVE] at local time',
        arguments: {
            CURVE: {type: ArgumentType.STRING, defaultValue: '0:350; 1:10'}
        }
    },
    {
        opcode: 'stepCurve',
        blockType: BlockType.REPORTER,
        text: 'step curve [CURVE] at local time',
        arguments: {
            CURVE: {type: ArgumentType.STRING, defaultValue: '0:one; 1:two'}
        }
    },
    {
        opcode: 'instanceId',
        blockType: BlockType.REPORTER,
        text: 'component instance id'
    },
    {
        opcode: 'instanceSeed',
        blockType: BlockType.REPORTER,
        text: 'component instance seed [SEED]',
        arguments: {
            SEED: numberArgument(1)
        }
    }
];

const getObjectBlockMenus = () => ({
    blendMode: {
        acceptReporters: true,
        items: BLEND_MODES
    },
    easing: {
        acceptReporters: true,
        items: ANIMATION_EASING_TYPES
    },
    matteMode: {
        acceptReporters: true,
        items: MATTE_MODES
    },
    shapeType: {
        acceptReporters: true,
        items: SHAPE_TYPES
    },
    timeLoopMode: {
        acceptReporters: true,
        items: TIME_LOOP_MODES
    },
    localTimeMode: {
        acceptReporters: true,
        items: LOCAL_TIME_MODES
    },
    echoMode: {
        acceptReporters: true,
        items: ECHO_MODES
    },
    vectorComponent: {
        acceptReporters: true,
        items: VECTOR_COMPONENTS
    },
    pathComponent: {
        acceptReporters: true,
        items: ['x', 'y']
    }
});

export {
    BLEND_MODES,
    ECHO_MODES,
    MATTE_MODES,
    SHAPE_TYPES,
    TIME_LOOP_MODES,
    VECTOR_COMPONENTS,
    getObjectBlockDefinitions,
    getObjectBlockMenus
};
