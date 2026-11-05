t=open('walk.template.html').read()
t=t.replace('__SUNJS__',open('../sun/sun.js').read()).replace('@@DSM@@',open('../sun/dsm.json').read()).replace('@@TERRAIN@@',open('terrain.json').read())
open('garden-walk.html','w').write(t); print(len(t))
