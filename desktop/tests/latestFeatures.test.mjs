import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AudioPlayer } from '../src/MediaPlayer.tsx';
import { zipSync, strToU8 } from 'fflate';
import { boundedEpubResponse, resolveEpubSection, validateEpubArchive } from '../src/utils/epubSafety.ts';
import { newWhiteboard, newWhiteboardItem, parseWhiteboard, serializeWhiteboard } from '../src/utils/whiteboard.ts';
import { faviconUrl } from '../src/utils/siteIcons.ts';
import { newestUpdate, newerVersion } from '../src/utils/updates.ts';

if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
let failures = 0; const check = (name, ok) => { if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const rejects = async (fn) => { try { await fn(); return false; } catch { return true; } };
const buf = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
console.log('\nwhiteboard, site icons and ebook helpers');
const audioMarkup = renderToStaticMarkup(React.createElement(AudioPlayer, {url: 'data:audio/wav;base64,AA==', name: 'song.wav'}));
check('audio player reserves artwork metadata and lookup space while loading', audioMarkup.includes('audio-artist') && audioMarkup.includes('audio-cover-slot'));
const board = newWhiteboard(), a = newWhiteboardItem('text', 5, 8), b = newWhiteboardItem('todo', 250, 8);
board.items.push(a, b); board.connections.push({ from:a.id, to:b.id, color:'#8899aa' });
check('whiteboards round-trip content and connections', parseWhiteboard(serializeWhiteboard(board))?.connections.length === 1);
check('whiteboards reject dangling connections and unknown future fields', !parseWhiteboard(JSON.stringify({ ...board, connections:[{from:a.id,to:'missing',color:'#8899aa'}] })) && !parseWhiteboard(JSON.stringify({...JSON.parse(serializeWhiteboard(board)), version:5})));
check('whiteboards reject unsafe embedded image data', !parseWhiteboard(JSON.stringify({ ...board, items:[{...a,type:'image',image:'data:image/svg+xml;base64,PHN2Zz4='}], connections:[] })));
const legacyItem={id:'old',type:'text',x:10,y:20,text:'safe',done:false,color:'#abcdef',image:''};
const legacyBoard={format:'comet-whiteboard',version:1,items:[legacyItem],connections:[]}, migrated=parseWhiteboard(JSON.stringify(legacyBoard));
check('legacy whiteboards migrate in memory with default dimensions and preserve content',migrated?.version===2&&migrated.items[0].text==='safe'&&migrated.items[0].width===240&&migrated.strokes.length===0);
check('legacy documents reject shapes or unknown fields instead of silently changing them',!parseWhiteboard(JSON.stringify({...legacyBoard,items:[{...legacyItem,type:'shape'}]}))&&!parseWhiteboard(JSON.stringify({...legacyBoard,extra:true})));
check('whiteboard rejects unbounded strokes and malformed dimensions',!parseWhiteboard(JSON.stringify({...board,items:[{...a,width:1}]}))&&!parseWhiteboard(JSON.stringify({...board,strokes:[{id:'s',color:'#123456',width:4,points:[{x:-1,y:0}]}]})));
const smallShape={...newWhiteboardItem('shape',20,20),width:80,height:60};
const smallBoard={...board,items:[smallShape],connections:[]};
check('small shapes use version 3 and version 2 retains its original size rules',!parseWhiteboard(JSON.stringify(smallBoard))&&parseWhiteboard(serializeWhiteboard(smallBoard))?.version===3&&parseWhiteboard(serializeWhiteboard(smallBoard))?.items[0].width===80);
check('ordinary version 2 boards continue to serialize as version 2',JSON.parse(serializeWhiteboard(board)).version===2);
const filledBoard={...smallBoard,items:[{...smallShape,filled:true}]};const serializedFilled=serializeWhiteboard(filledBoard), parsedFilled=parseWhiteboard(serializedFilled);
check('filled shapes use version 4 and preserve the fill on round-trip',JSON.parse(serializedFilled).version===4&&parsedFilled?.items[0].filled===true);
check('version 4 is retained after turning a fill back off',JSON.parse(serializeWhiteboard({...parsedFilled,items:parsedFilled.items.map(item=>({...item,filled:false}))})).version===4);
check('old versions default shapes to unfilled and do not gain a new field on save',parseWhiteboard(serializeWhiteboard(smallBoard))?.items[0].filled===false&&!('filled' in JSON.parse(serializeWhiteboard(smallBoard)).items[0]));


const css=readFileSync('src/index.css','utf8'),epubSource=readFileSync('src/EpubView.tsx','utf8');
check('EPUB wrapper styles cannot constrain epub.js paginated inner views',css.includes('.comet-epub-view {')&&!/^\s*\.epub-view\s*\{/m.test(css)&&epubSource.includes('comet-epub-view'));
check('EPUB section links resolve relative to the navigation file and only target the reading spine',resolveEpubSection('../Text/two.xhtml#part','nav/toc.xhtml','OEBPS/content.opf',['Text/two.xhtml'])==='Text/two.xhtml#part'&&!resolveEpubSection('https://evil.test/x','nav/toc.xhtml','OEBPS/content.opf',['Text/two.xhtml'])&&!resolveEpubSection('../../outside.xhtml','nav/toc.xhtml','OEBPS/content.opf',['Text/two.xhtml'])&&!resolveEpubSection('%6aavascript:alert(1)','nav/toc.xhtml','OEBPS/content.opf',['Text/two.xhtml']));


check('site icons do not disclose local addresses', !faviconUrl('http://127.0.0.1/private') && !faviconUrl('http://0.0.0.0/') && !faviconUrl('http://100.64.0.1/') && !faviconUrl('http://printer.local/') && !!faviconUrl('https://example.com/a'));
const zip = zipSync({'META-INF/container.xml':strToU8('<container/>'),'OEBPS/chapter.xhtml':strToU8('hello'.repeat(5000))});
validateEpubArchive(buf(zip)); check('accepts a normal compressed ebook archive', true);
check('rejects unsafe ebook paths', await rejects(()=>validateEpubArchive(buf(zipSync({'../escape':strToU8('x')})))));
const forged = zip.slice(), dv = new DataView(forged.buffer); let central = -1;
for (let i=0;i<forged.length-4;i++) if (dv.getUint32(i,true)===0x02014b50 && dv.getUint32(i+24,true)>1000) { central=i; break; }
if (central >= 0) dv.setUint32(central+24, 1, true);
check('catches forged ZIP sizes by counting actual deflate output', central >= 0 && await rejects(()=>validateEpubArchive(buf(forged))));
const stream = new ReadableStream({start(c){c.enqueue(new Uint8Array(12)); c.enqueue(new Uint8Array(12)); c.close();}});
check('limits streamed EPUB bytes even without Content-Length', await rejects(()=>boundedEpubResponse(new Response(stream), 16)));
const version='0.2.0', filename=`Comet-${version}-windows-setup.exe`, url=`https://github.com/MarchTheDev/Comet/releases/download/v${version}/${filename}`;
const releases=[{tag_name:'v0.9.0',draft:true},{tag_name:`v${version}`,assets:[{name:filename,digest:`sha256:${'a'.repeat(64)}`,browser_download_url:url}]}];
const update = newestUpdate(releases,'0.1.0');
check('update checks ignore drafts and require an official digest-bearing installer', update?.version === version && update.installer?.digest === 'a'.repeat(64) && newerVersion('1.10.0','1.9.9'));
const shortVersion = '1.0', shortName = `Comet-${shortVersion}-windows-setup.exe`;
const shortRelease = { tag_name: `v${shortVersion}`, assets: [{ name: shortName, digest: `sha256:${'b'.repeat(64)}`, browser_download_url: `https://github.com/MarchTheDev/Comet/releases/download/v${shortVersion}/${shortName}` }] };
const shortUpdate = newestUpdate([shortRelease], '0.1.0');
check('two-part release labels resolve to their exact installer while comparing as semver', shortUpdate?.version === '1.0' && shortUpdate.installer?.name === shortName && newerVersion('1.0', '0.1.0') && newerVersion('1.0.1', '1.0') && !newerVersion('1.0', '1.0.0') && !newerVersion('1.0.0', '1.0'));
check('update labels reject unsafe or malformed versions', ['1', '1.', '1.0.0.0', '1.0-beta', '1.0/evil', '1234567.0'].every(value => !newerVersion(value, '0.1.0')));
check('untrusted installer URLs never become executable update offers', !newestUpdate([{...releases[1],assets:[{...releases[1].assets[0],browser_download_url:'https://evil.test/setup.exe'}]}],'0.1.0')?.installer);
// Comet Mobile's releases are in the same repository, tagged mobile-v…: the desktop app must never offer one as an update of itself.
check('a Comet Mobile release is never taken for a desktop update', newestUpdate([{ tag_name: 'mobile-v9.9.9', draft: false, prerelease: false, assets: [] }], '0.1.0') === null && newestUpdate([{ tag_name: 'mobile-v9.9.9', draft: false, prerelease: true, assets: [] }], '0.1.0', { includePrereleases: true }) === null && newestUpdate([{ tag_name: 'mobile-v9.9.9', assets: [] }, ...releases], '0.1.0')?.version === update?.version);
globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
