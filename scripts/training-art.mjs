import {chromium} from 'playwright-core'
import fs from 'node:fs/promises'
const browser=await chromium.launch({channel:'chrome'})
try {
  const page=await browser.newPage({viewport:{width:900,height:500}})
  const images=await page.evaluate(()=>{
    document.body.style='margin:0;display:grid;grid-template-columns:repeat(3,1fr);place-items:center;height:100vh;background:#e0e5ec'
    let ctx
    const purple=['#bcbbff','#9285fb','#6a59e3','#5542c5']
    const lilac=['#e4d9ff','#bdaafe','#9575dc','#8169c3']
    const lake=['#b3f5e8','#77dbcf','#46abae','#438c9a']
    const cream=['#ffffff','#f5f7ff','#d4dced','#aaafce']
    const navy=['#a3b1d2','#7785b3','#536898','#45547b']
    const blue=['#c7ebff','#92cefe','#658ee6','#546fc1']
    const lemon=['#fff4c4','#ffda7a','#ecac4d','#bf8647']
    const move=(x,y,deg,render,scaleX=1,scaleY=1)=>{
      ctx.save();ctx.translate(x,y);ctx.rotate(deg*Math.PI/180);ctx.scale(scaleX,scaleY);render();ctx.restore()
    }
    const oval=(x,y,w,h)=>{const s=new Path2D();s.ellipse(x,y,w,h,0,0,Math.PI*2);return s}
    const rect=(x,y,w,h,r)=>{const s=new Path2D();s.roundRect(x,y,w,h,r);return s}
    const curve=d=>new Path2D(d)
    function coat(shape,colors,box,depth=3,shadow=.24){
      const [x,y,w,h]=box
      ctx.save()
      if(shadow){
        ctx.shadowColor='rgba(57,63,112,'+shadow+')'
        ctx.shadowBlur=4*(4+depth*.6);ctx.shadowOffsetY=4*(depth+2);ctx.shadowOffsetX=4*(depth*.58)
        ctx.fillStyle=colors[3];ctx.fill(shape)
        ctx.shadowColor='transparent'
      }
      for(let i=depth;i>=0;i--){
        const g=ctx.createLinearGradient(x,y,x+w*.8,y+h)
        g.addColorStop(0,colors[i?1:0])
        g.addColorStop(.48,colors[i?2:1])
        g.addColorStop(1,colors[i?3:2])
        ctx.save();ctx.translate(i*.62,i);ctx.fillStyle=g;ctx.fill(shape);ctx.restore()
      }
      ctx.clip(shape)
      ctx.lineWidth=3.5
      const rim=ctx.createLinearGradient(x,y,x+w*.22,y+h*.95)
      rim.addColorStop(0,'#ffffffb0');rim.addColorStop(.6,'#ffffff16');rim.addColorStop(1,'#58618a21')
      ctx.strokeStyle=rim;ctx.stroke(shape)
      ctx.restore()
    }
    const pill=(x,y,w,h,r,colors,thick=3,shadow=.25)=>coat(rect(x,y,w,h,r),colors,[x,y,w,h],thick,shadow)
    const disc=(x,y,r,colors,thick=2,shade=.14)=>coat(oval(x,y,r,r),colors,[x-r,y-r,r*2,r*2],thick,shade)
    function line(d,color,width){
      ctx.save();ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke(curve(d));ctx.restore()
    }
    const paint=[
      ()=>move(127,106,0,()=>{
        coat(oval(0,55,66,9),lake,[-66,46,132,18],3,.14)
        for(const sign of [-1,1])move(0,44,sign*56,()=>{
          coat(curve('M0 0Q-66 -35 -10 -99Q0 -110 10 -99Q66 -35 0 0Z'),lake,[-40,-110,80,110],5)
        })
        for(const sign of [-1,1])move(0,41,sign*30,()=>{
          coat(curve('M0 0Q-57 -39 -8 -108Q0 -120 8 -108Q57 -39 0 0Z'),lilac,[-30,-110,60,104],4)
        })
        coat(curve('M0 43C-47 17 -35 -39 -6 -72Q0 -79 6 -72C35 -39 47 17 0 43Z'),purple,[-35,-65,70,106],4)
        line('M-20 -26Q-18 -39 -9 -50','#ffffffa3',4)
        disc(0,23,15,lemon,3)
      }),
      ()=>move(123,96,-10,()=>{
        pill(-89,-36,177,83,30,navy,6)
        pill(-89,-43,177,82,28,cream,3)
        move(-35,-3,-5,()=>{
          coat(curve('M-5 -43Q0 -56 7 -43L17 -22 41 -18Q55 -16 45 -5L27 12 31 36Q32 49 21 43L0 32 -22 43Q-35 49 -32 35L-27 12 -45 -5Q-55 -16 -41 -18L-17 -22Z'),lemon,[-45,-48,92,95],6)
          line('M-30 -11L-12 -15 -3 -33','#fffffac4',5)
        })
        disc(48,-3,24,lake,5)
        line('M36 -9Q39 -16 48 -17','#fff9',4)
        for(const [x,y,r] of [[19,-59,10],[65,-65,7],[-75,57,6]])disc(x,y,r,purple,2)
      }),
      ()=>move(126,94,10,()=>{
        pill(-71,-70,142,140,25,blue,6)
        const digits=['M-8 -8L1 -15V14','M-11 -9Q0 -22 9 -10Q14 -4 0 6L-10 13H12','M-9 -14H9L-3 -1C17 -6 16 19 -9 13','M-12 1L-3 10 13 -10']
        for(const [i,color] of [cream,lake,lemon,purple].entries())move(i%2?32:-32,i<2?-33:30,0,()=>{
          pill(-28,-28,56,56,14,color,3)
          line(digits[i],i?'#fff':'#6680b5',8)
        })
      }),
      ()=>move(128,100,0,()=>{
        move(-27,-6,-15,()=>{
          pill(-48,-61,96,123,20,lilac,5)
          line('M-26 -26H19L-11 28','#f8f5ff',13)
        })
        move(32,0,11,()=>{
          pill(-44,-59,88,116,19,cream,5)
          line('M-21 -18C-11 -39 25 -33 18 -9Q14 2 -19 26H21','#8373e4',14)
        })
        disc(63,-50,20,lemon,4)
        line('M53 -51L61 -44 72 -57','#fff',6)
      }),
      ()=>move(124,93,-9,()=>{
        pill(-79,-52,106,107,27,purple,7)
        pill(-59,-32,66,67,13,cream,2)
        disc(42,12,49,lake,7,.3)
        line('M10 3Q15 -16 35 -21','#fff9',6)
        move(38,-53,18,()=>{
          coat(curve('M0 -19L21 16Q24 21 18 21H-19Q-26 21 -22 15L-5 -19Q-2 -24 0 -19Z'),lemon,[-22,-22,44,44],3)
        })
      }),
      ()=>move(118,90,-5,()=>{
        coat(curve('M-76 -25Q-76 -59 -40 -59H40Q76 -59 76 -25V20Q76 52 40 52H-14L-42 73Q-50 79 -50 69V51Q-76 47 -76 20Z'),lake,[-76,-59,152,130],7)
        pill(-49,-26,82,11,6,cream,2,.1)
        pill(-49,0,63,11,6,cream,2,.1)
        move(54,20,40,()=>{
          pill(-16,-59,32,114,10,lemon,4)
          pill(-16,-65,32,23,8,lilac,3)
          pill(-17,-45,34,11,4,cream,2)
          coat(curve('M-16 43H16L3 71Q0 78 -3 71Z'),cream,[-16,42,32,30],2)
          coat(curve('M-7 62H7L2 72Q0 76 -2 72Z'),navy,[-7,62,14,11],1)
        })
      })
    ]
    return paint.map((draw,i)=>{
      const c=document.createElement('canvas')
      c.width=256*4;c.height=200*4
      ctx=c.getContext('2d')
      ctx.lineJoin=ctx.lineCap='round'
      ctx.scale(4,4)
      draw()
      c.style.width='240px'
      document.body.append(c)
      return c.toDataURL('image/webp',.94).split(',')[1]
    })
  })
  for(const [i,img] of images.entries())await fs.writeFile('src/art/training'+i+'.webp',Buffer.from(img,'base64'))
  await fs.mkdir("test-results",{recursive:true})
  await page.screenshot({path:'test-results/training-art.png'})
} finally {await browser.close()}
