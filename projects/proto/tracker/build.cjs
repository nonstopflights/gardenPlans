// Run with node build.cjs [destination.html] to make a portable offline preview.
process.chdir(__dirname)
const fs=require('node:fs'), {execFileSync}=require('node:child_process')
const icons=require('lucide-react'), {createElement}=require('react'), {renderToStaticMarkup}=require('react-dom/server')
const data=name=>require('../../../data/'+name+'.json')
const seeds=data('seeds'), photos=data('photos')
for (const s of seeds) {
 const file=photos.find(p=>p.seed===s.id)?.file
 if(file && fs.existsSync('../../../media/photos/'+file)){
 const bytes=execFileSync('magick',['../../../media/photos/'+file+'[0]','-auto-orient','-thumbnail','800x540>','-quality','82','webp:-'])
 s.img='data:image/webp;base64,'+bytes.toString('base64')
 }
}
const glyphs={}
for(const name of 'Sprout Leaf Search Plus ChevronRight CalendarDays RotateCcw X Package MapPin Grid2x2 Check ArrowLeft NotebookPen'.split(' ')){
 glyphs[name]=renderToStaticMarkup(createElement(icons[name],{size:18,'aria-hidden':true}))
}
// Inline the same design tokens, components and SVG marks used by the app.
const read=file=>fs.readFileSync('../../../src/'+file,'utf8')
const css=['garden-cards','base','screens'].map(name=>read('theme/'+name+'.css')).join('\n')
const shell=read('shell/Shell.tsx')
const svg=markup=>markup.replaceAll('strokeWidth','stroke-width').replaceAll('strokeLinecap','stroke-linecap').replaceAll('strokeLinejoin','stroke-linejoin')
const frame=shell.match(/<svg [^>]+>\s*\{children\}\s*<\/svg>/)[0]
glyphs.nav=['Inbox','Sun','Grid','Leaf','Packet','Tray','Cube'].map(name=>{
 const body=shell.split('function '+name+'Icon()')[1].split('<Icon>')[1].split('</Icon>')[0]
 return svg(frame.replace('{children}',body))
})
glyphs.Sprout=svg(read('shell/SignIn.tsx').split('function SproutMark()')[1].match(/<svg[^]*?<\/svg>/)[0])
const demo={seeds,plants:data('plants'),beds:data('beds').map(b=>b.id),glyphs}
fs.writeFileSync(process.argv[2]||'index.html',fs.readFileSync('tracker.html','utf8').replace('/*THEME*/',()=>css).replace('/*DATA*/',()=>JSON.stringify(demo).replaceAll('<','\\u003c')))
