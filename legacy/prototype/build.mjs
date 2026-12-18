// Export a standalone offline demonstration and a minimal static hosting directory.
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const read=p=>readFile(join(root,p),'utf8');
const html=await read('index.html'), css=await read('styles.css');
const planner=(await read('src/planner.js')).replace(/^export /gm,'');
const app=(await read('src/app.js')).replace(/^import .*? from ['"].\/planner\.js['"];\r?\n/,'');
const bundled=html.replace('<link rel="stylesheet" href="./styles.css">','<style>\n'+css+'\n</style>').replace('<script type="module" src="./src/app.js"></script>','<script type="module">\n'+planner+'\n'+app+'\n</script>');
await mkdir(join(root,'dist','src'),{recursive:true});
for(const file of ['index.html','styles.css','src/planner.js','src/app.js']) await copyFile(join(root,file),join(root,'dist',file));
await writeFile(join(root,'dist','PowerBatch.html'),bundled);
console.log('Created dist/PowerBatch.html and static hosting files.');
