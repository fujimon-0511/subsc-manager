import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c=n; for(let k=0;k<8;k++) c=(c&1)?0xedb88320^(c>>>1):c>>>1; return c>>>0; });
function crc(buf) { let c=0xffffffff; for(const b of buf)c=crcTable[(c^b)&255]^(c>>>8); return (c^0xffffffff)>>>0; }
function chunk(type,data) { const name=Buffer.from(type); const body=Buffer.concat([name,data]); const len=Buffer.alloc(4); len.writeUInt32BE(data.length); const sum=Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len,body,sum]); }
function png(size) {
  const rows=Buffer.alloc((size*4+1)*size);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) { const off=y*(size*4+1)+1+x*4; const cx=x/size,cy=y/size; const bg=[245,244,239]; const inside=cx>.18&&cx<.82&&cy>.2&&cy<.8; const ring=inside&&(cx<.29||cx>.71||cy<.29||cy>.71); const mark=inside&&((cx>.39&&cx<.61&&cy>.39&&cy<.61)||(Math.abs(cx-.5)<.035&&cy>.27&&cy<.73)); const color=mark?[35,87,79]:ring?[44,112,101]:bg; rows.set([...color,255],off); }
  const ihdr=Buffer.alloc(13); ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
await mkdir('public',{recursive:true});
for(const [name,size] of [['apple-touch-icon.png',180],['icon-192.png',192],['icon-512.png',512]]) await writeFile(`public/${name}`,png(size));
