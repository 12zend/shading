const fs = require('fs');
const path = require('path');

const PLUGINS_DIR = process.env.SHADING_PLUGINS_DIR || path.resolve(__dirname, '../shading-plugins');

/**
 * Tests that load the official plugins (test/helpers/official-plugins.js) need a checkout of shading-plugins.
 * Without one they are left out, so every other test still runs.
 * @returns {string[]} patterns of the test files to leave out
 */
const findTestsWithoutPlugins = () => {
    if (fs.existsSync(path.join(PLUGINS_DIR, 'blur', 'shading-plugin.json'))) return [];
    const files = [];
    const walk = directory => {
        for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
            const file = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                walk(file);
            } else if (/\.test\.jsx?$/.test(entry.name) &&
                fs.readFileSync(file, 'utf8').includes('helpers/official-plugins')) {
                files.push(file);
            }
        }
    };
    walk(path.join(__dirname, 'test', 'unit'));
    // eslint-disable-next-line no-console
    console.warn(`No shading-plugins checkout at ${PLUGINS_DIR}: leaving out ${files.length} test files. ` +
        'Clone https://github.com/12zend/shading-plugins or set SHADING_PLUGINS_DIR to run them.');
    return files.map(file => `${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
};

module.exports = {
    testPathIgnorePatterns: [
        '<rootDir>/.engine-cache/',
        '<rootDir>/scratch-blocks/',
        '<rootDir>/scratch-render/',
        '<rootDir>/scratch-vm/'
    ].concat(findTestsWithoutPlugins()),
    // Tests that load WebAssembly solvers need several seconds when every worker is busy.
    testTimeout: 30000,
    setupFiles: [
        'raf/polyfill',
        '<rootDir>/test/helpers/jsdom-globals.js',
        '<rootDir>/test/helpers/enzyme-setup.js'
    ],
    testEnvironmentOptions: {
        customExportConditions: [
            'node',
            'node-addons'
        ]
    },
    // The model loaders and exporters of Three.js are only published as ES modules, and .babelrc does not reach them.
    transform: {
        '/node_modules/three/examples/jsm/.*\\.js$': ['babel-jest', {
            presets: [['@babel/preset-env', {targets: {node: 'current'}}]]
        }],
        '\\.[jt]sx?$': 'babel-jest'
    },
    transformIgnorePatterns: [
        '/node_modules/(?!three/examples/jsm/)'
    ],
    modulePathIgnorePatterns: [
        '<rootDir>/.engine-cache/'
    ],
    moduleNameMapper: {
        '^scratch-render/src/(.*)$': '<rootDir>/scratch-render/src/$1',
        '^cheerio$': '<rootDir>/test/__mocks__/cheerio.js',
        '^scratch-audio$': '<rootDir>/node_modules/scratch-audio/src/index.js',
        '^!arraybuffer-loader!.*$': '<rootDir>/test/__mocks__/arraybuffer-loader-mock.js',
        '^!raw-loader!.*$': '<rootDir>/test/__mocks__/raw-loader-mock.js',
        // eslint-disable-next-line max-len
        '\\.(jpg|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga|wasm)$': '<rootDir>/test/__mocks__/fileMock.js',
        '\\.(vert|frag)$': '<rootDir>/test/__mocks__/fileMock.js',
        '\\.(css|less)$': '<rootDir>/test/__mocks__/styleMock.js',
        'editor-msgs(\\.js)?$': '<rootDir>/test/__mocks__/editor-msgs-mock.js'
    }
};
