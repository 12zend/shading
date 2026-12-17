import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const DOCUMENTS = ['AGENTS.md', 'README.md'].concat(
    fs.readdirSync(path.join(ROOT, 'docs')).filter(name => name.endsWith('.md'))
        .map(name => `docs/${name}`)
);
const REPOSITORY_PATH = /`((?:docs|scratch-blocks|scratch-render|scratch-vm|scripts|src|test)\/[\w./-]*)`/g;

describe('documentation', () => {
    test.each(DOCUMENTS)('%s names files that exist', document => {
        const text = fs.readFileSync(path.join(ROOT, document), 'utf8');
        const missing = Array.from(text.matchAll(REPOSITORY_PATH), match => match[1])
            .filter(file => !fs.existsSync(path.join(ROOT, file)));

        expect(missing).toEqual([]);
        expect(text).not.toContain('/Users/');
    });
});
