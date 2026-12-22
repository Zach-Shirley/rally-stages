import sys
from PIL import Image
n=sys.argv[2:];c=int(sys.argv[1]);ims=[Image.open(f'shots/{x}.png').convert('RGB') for x in n];w,h=ims[0].size;r=(len(n)+c-1)//c
o=Image.new('RGB',(w*c,h*r))
for i,m in enumerate(ims):o.paste(m,((i%c)*w,(i//c)*h))
k=min(1,1950/(w*c));o.resize((int(w*c*k),int(h*r*k))).save('shots/sheet.jpg',quality=88)
