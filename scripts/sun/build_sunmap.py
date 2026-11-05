t=open('sunmap.template.html').read()
t=t.replace('__SUNJS__',open('sun.js').read()).replace('__DSM__',open('dsm.json').read())
open('garden-sun-map.html','w').write(t); print(len(t))
