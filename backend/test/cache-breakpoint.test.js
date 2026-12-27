import assert from 'assert';
import { withCacheBreakpoint } from '../lib/messageContent.js';

const mark = { type: 'ephemeral' };

const plain = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }];
const out = withCacheBreakpoint(plain);
assert.deepStrictEqual(out[2].content, [{ type: 'text', text: 'c', cache_control: mark }]);
assert.strictEqual(out[0], plain[0]);
assert.strictEqual(plain[2].content, 'c', 'input is not changed');

const image = { type: 'image', source: {} };
const blocks = [{ role: 'user', content: [image, { type: 'text', text: 'see' }] }];
const marked = withCacheBreakpoint(blocks)[0].content;
assert.strictEqual(marked[0], image);
assert.deepStrictEqual(marked[1].cache_control, mark);
assert.strictEqual(blocks[0].content[1].cache_control, undefined);

assert.deepStrictEqual(withCacheBreakpoint([]), []);
const empty = [{ role: 'user', content: '' }];
assert.strictEqual(withCacheBreakpoint(empty), empty);

console.log('PASS: cache breakpoint');
