import { sites, start, squad as squadSize, players, breeds, breed, apex as apexId, low, guard, self, shown } from './arena.js';
import { program } from './gl.js';
import { roomLight } from './world.js';

const { sin, cos, exp, PI, hypot, min, max } = Math;
const tau = 2 * PI;
const hull = 0, gun = 1, flash = 2, filament = 3, jaw = 4, pedestal = 5, turretFlash = 6;
// The fourth paint component is the material: 0 metal, .7 a dark wet cavity,
// 1 membrane, 1.25 thin translucent protein and 2 an actual light source.
const graphite = [.04,.041,.045,0], steel = [.15,.145,.138,0], ceramic = [.21,.2,.185,0];
const cyan = [.02,1.15,1.75,2], amber = [1.8,.55,.03,2];
const lumen = [.013,.003,.004,.7];
const texelDensity = .6; // texture repeats per world unit
const boreX = .55, boreY = -.2, boreZ = 1.56;
const turretHeight=1.2, turretReach=1.1;
const stride = 13;
const capacity=players+1+2+1; // roster, charge, two hunters, turret
// Instances are drawn model by model, so visit fighters in that order.
const kindOf=id=>id<squadSize?0:1+breed(id);
const order=Array.from({length:players},(_,id)=>id).sort((a,b)=>kindOf(a)-kindOf(b));
const bossModel=1+breeds, chargeModel=bossModel+1, hunterModel=chargeModel+1, turretModel=hunterModel+2;

// Presentation only. Keep the front cell in the same spot even when solo,
// and stagger the four rear viruses vertically to clear the Runner's lance.
const bloodLineup=[[42,62,1.55],[38,62,1.55],[34,62,1.55]];
const germLineup=[[34,6,1.55],[36.9,9.4,1.44],[40.4,9.5,4.12],[38.9,11.7,1.18],[37.4,10,3.56]];

// All the models share one immutable vertex/index buffer. A ring is a centre,
// radius, optional material and optional second radius for elliptical sections.
function makeMeshes(gl) {
  const vertices = [], indices = [];
  function point(x,y,z, material, u,v,joint) {
    vertices.push(x,y,z, 0,0,0, ...material, u,v,joint);
  }
  function quad(a,b,c,d) { indices.push(a,b,c, a,c,d); }

  // Differentiate the actual surface, including lobes, bends and the inward
  // slope of the red cell's dimples. Wrap the normals across the UV seam.
  function surface(n,m,joint,sample,repeatU=1,repeatV=1) {
    const base = vertices.length / stride, row = n+1;
    for (let j=0;j<=m;j++) for (let i=0;i<=n;i++) {
      const u=i/n, v=j/m;
      const [x,y,z,paint]=sample(tau*u,j,v);
      point(x,y,z,paint,u*repeatU,v*repeatV,joint);
    }
    for (let j=0;j<=m;j++) for (let i=0;i<=n;i++) {
      const id=base+j*row+i, k=id*stride;
      const a=(id+(i===0?n-1:-1))*stride, b=(id+(i===n?1-n:1))*stride;
      const c=k-(j?row*stride:0), d=k+(j<m?row*stride:0);
      const ax=vertices[b]-vertices[a], ay=vertices[b+1]-vertices[a+1], az=vertices[b+2]-vertices[a+2];
      const bx=vertices[d]-vertices[c], by=vertices[d+1]-vertices[c+1], bz=vertices[d+2]-vertices[c+2];
      const nx=ay*bz-az*by, ny=az*bx-ax*bz, nz=ax*by-ay*bx;
      const len=hypot(nx,ny,nz);
      vertices[k+3]=nx/len; vertices[k+4]=ny/len; vertices[k+5]=nz/len;
      if (i<n && j<m) quad(id,id+1,id+row+1,id+row);
    }
  }

  // Whole repeats join invisibly; a slender part shows only a sliver instead.
  function around(radius) {
    const repeat=tau*radius*texelDensity;
    return repeat>.6?max(1,Math.round(repeat)):repeat;
  }

  function tube(rings,paint,n=10,joint=hull) {
    let ux,uy,uz,vx,vy,vz,span=0,widest=0;
    rings.forEach((ring,j)=>{
      widest=max(widest,ring[3]);
      if(j)span+=hypot(ring[0]-rings[j-1][0],ring[1]-rings[j-1][1],ring[2]-rings[j-1][2]);
    });
    surface(n,rings.length-1,joint,(angle,j)=>{
      if (!angle) {
        const a=rings[max(0,j-1)], b=rings[min(rings.length-1,j+1)];
        const x=b[0]-a[0], y=b[1]-a[1], z=b[2]-a[2];
        // Parallel-transport the cross section so bends never flip the tube.
        if (!j) { ux=+(Math.abs(x)<hypot(y,z)); uy=1-ux; uz=0; }
        vx=y*uz-z*uy; vy=z*ux-x*uz; vz=x*uy-y*ux;
        const v=hypot(vx,vy,vz);
        vx/=v; vy/=v; vz/=v;
        ux=vy*z-vz*y; uy=vz*x-vx*z; uz=vx*y-vy*x;
        const u=hypot(ux,uy,uz);
        ux/=u; uy/=u; uz/=u;
      }
      const [x,y,z,r,color=paint,h=r]=rings[j];
      const u=max(.0001,r)*cos(angle), v=max(.0001,h)*sin(angle);
      return [x+u*ux+v*vx, y+u*uy+v*vy, z+u*uz+v*vz, color];
    },around(widest),span*texelDensity);
  }

  // A turned organic part on any axis. Profile rows are height, radius, paint
  // and raggedness of the edge; a profile may fold back into its own lumen.
  function lathe([px,py,pz],[dx,dy,dz],profile,n=6,lobes=0,relief=0) {
    const d=hypot(dx,dy,dz);
    dx/=d; dy/=d; dz/=d;
    let ux=dz, uy=0, uz=-dx;
    if (Math.abs(dy)>.9) { ux=1-dx*dx; uy=-dx*dy; uz=-dx*dz; }
    const u=hypot(ux,uy,uz);
    ux/=u; uy/=u; uz/=u;
    const vx=dy*uz-dz*uy, vy=dz*ux-dx*uz, vz=dx*uy-dy*ux;
    let span=0,widest=0;
    profile.forEach(([h,r],j)=>{
      widest=max(widest,r);
      if(j)span+=hypot(h-profile[j-1][0],r-profile[j-1][1]);
    });
    surface(n,profile.length-1,hull,(a,j)=>{
      const [h,radius,paint,rag=0]=profile[j];
      const r=max(.0001,radius)*(1+relief*cos(lobes*a)), c=r*cos(a), s=r*sin(a);
      const t=h+rag*(sin(3*a+px*9)+.6*sin(5*a+py*7));
      return [px+dx*t+ux*c+vx*s, py+dy*t+uy*c+vy*s, pz+dz*t+uz*c+vz*s, paint];
    },around(widest),span*texelDensity);
  }

  // A turned part with a small bevel and recessed end caps.
  function barrel(x,y,z,length,r,paint,joint=gun,n=12,vertical=false) {
    const bevel=min(r*.16,length*.18);
    const section=(t,s)=>vertical?[x,y+t,z,s]:[x,y,z+t,s];
    tube([section(0,0),section(.0001,r-bevel),section(bevel,r),
      section(length-bevel,r),section(length-.0001,r-bevel),section(length,0)],paint,n,joint);
  }

  // Hard normals on the machined flats and their clipped corners.
  function plate(x,y,z,w,h,l,paint,joint=gun) {
    const a=w/2,b=h/2,c=min(.035,a*.36,b*.36),front=z+l/2,back=z-l/2;
    const path=[[-a+c,-b],[a-c,-b],[a,-b+c],[a,b-c],[a-c,b],[-a+c,b],[-a,b-c],[-a,-b+c]];
    // Planar texture coordinates across the caps and along the sides.
    function corner(i,z,nx,ny,nz) {
      const [dx,dy]=path[i], u=nz?dx:dx*ny-dy*nx, v=nz?dy:z;
      vertices.push(x+dx,y+dy,z,nx,ny,nz,...paint,u*texelDensity+x,v*texelDensity+y,joint);
    }
    for (let i=0;i<8;i++) {
      const j=(i+1)%8, dx=path[j][0]-path[i][0], dy=path[j][1]-path[i][1];
      const d=hypot(dx,dy), k=vertices.length/stride;
      corner(i,back,dy/d,-dx/d,0); corner(j,back,dy/d,-dx/d,0);
      corner(j,front,dy/d,-dx/d,0); corner(i,front,dy/d,-dx/d,0);
      quad(k,k+1,k+2,k+3);
    }
    for (const sign of [-1,1]) {
      const k=vertices.length/stride;
      for (let i=0;i<8;i++) corner(i,sign>0?front:back,0,0,sign);
      for (let i=1;i<7;i++) indices.push(k,k+i,k+i+1);
    }
  }

  function blood() {
    // A continuous biconcave disc. The two caps meet tangentially around the
    // thick rim, with a deeper, less transmissive crimson in each hollow.
    surface(60,38,hull,(a,j,t)=>{
      const p=.0002+(PI-.0004)*t, r=sin(p), rr=r*r, side=cos(p);
      // A soft, slightly collapsed rim and shallow puckers in the membrane.
      const edge=1+.031*r*sin(2*a+.9)+.021*r*sin(3*a+.4)+.013*rr*sin(7*a-1.1);
      const x=r*cos(a), y=r*sin(a);
      const pucker=sin(7*x+3*y+side)*cos(6*y-2*x)+.6*sin(11*y-5*x+2*side)*cos(9*x);
      const z=side*(.122+rr*(1.04-.33*rr))*(1+.036*pucker)+.045*rr*cos(2*a)+.022*r*sin(3*a+1);
      const pigment=.88+.16*pucker, full=min(1,rr*1.7);
      // Wind clockwise from the front pole so du × dv points out of the cell.
      return [.89*x*edge,-.91*y*edge,z,
        [(.07+.2*full)*pigment,(.006+.017*full)*pigment,(.008+.015*full)*pigment,1.08]];
    },3,2);

    // Suspended carbon cradle and twin return lines around the lower rim.
    for (const side of [-1,1]) {
      const arc=[];
      for (let i=0;i<=18;i++) {
        const a=-2.72+2.28*i/18;
        arc.push([.74*cos(a),.79*sin(a),side*(.36-.025*sin(a)),.057]);
      }
      tube(arc,graphite,8);
      const x=.68*side;
      plate(x,-.39,-.025,.192,.31,.81,graphite,hull);
      plate(x,-.39,-.426,.157,.242,.056,steel,hull);
      plate(x,-.41,-.46,.032,.13,.018,cyan,hull);
      plate(x,-.385,.395,.103,.083,.047,steel,hull);
      plate(x+side*.1,-.39,-.023,.027,.085,.52,steel,hull);
      plate(.315*side,-.81,0,.225,.235,.55,graphite,hull);
      plate(.315*side,-.85,-.283,.16,.045,.022,graphite,hull);
      barrel(.315*side,-.978,0,.106,.091,steel,hull,10,true);
      barrel(.315*side,-.99,0,.026,.069,graphite,hull,10,true);
    }
    plate(0,-.793,-.365,.39,.188,.143,steel,hull);
    plate(0,-.79,-.442,.2,.026,.02,cyan,hull);
    plate(.53,-.325,.04,.41,.34,.5,graphite,hull);

    // Offset gimbal: stock, magazine, receiver, recessed guide and vented shroud.
    const x=boreX,y=boreY;
    plate(x,y,-.305,.27,.32,.57,graphite);
    plate(x,y,-.565,.3,.335,.115,steel);
    plate(x,y,-.626,.194,.069,.02,graphite);
    plate(x,y,.296,.324,.338,.748,steel);
    plate(x,y-.243,.38,.208,.344,.25,graphite);
    plate(x,y-.413,.38,.236,.074,.277,steel);
    plate(x,y+.19,.317,.16,.072,.71,graphite);
    barrel(x,y+.265,.116,.338,.097,graphite);
    barrel(x,y+.265,.109,.014,.062,cyan);
    barrel(x,y+.265,.449,.014,.062,cyan);
    for (const side of [-1,1]) {
      plate(x+side*.16,y+.022,.295,.034,.174,.56,graphite);
      plate(x+side*.18,y+.052,.295,.018,.045,.463,steel);
      plate(x+side*.124,y,.872,.061,.172,.454,ceramic);
      for (let i=0;i<4;i++) plate(x+side*.156,y,.75+.084*i,.012,.117,.039,graphite);
    }
    barrel(x,y,.608,.499,.148,graphite);
    barrel(x,y,1.092,.059,.136,steel);
    barrel(x,y,1.14,.324,.079,steel);
    barrel(x,y,1.322,.218,.122,graphite);
    barrel(x,y,1.36,.042,.127,steel);
    barrel(x,y,1.532,.019,.093,steel);
    barrel(x,y,1.548,.012,.072,graphite);
  }

  const tone=([r,g,b,w],k)=>[r*k,g*k,b*k,w];
  const thin=([r,g,b])=>[r,g,b,1.25];
  const random=i=>{ const q=sin(i*127.1+3.7)*43758.5; return q-Math.floor(q); };
  // Evenly distributed directions, leaving a gap for the lance.
  function* directions(count) {
    for (let i=0;i<count;i++) {
      const y=(i+.5)*2/count-1, a=i*2.39996, r=Math.sqrt(1-y*y);
      const x=cos(a)*r, z=sin(a)*r;
      if (x>.4 && z>.1 && y<.2 && y>-.62) continue;
      yield [x,y,z,i];
    }
  }
  const wrinkles=(x,y,z)=>.034*sin(6*x+1.7*z)*cos(5*y-2*z)+.022*sin(8*z-5*y)*cos(9*x+2*y)
    +.03*(1-2*Math.abs(sin(5*y+3*sin(2.6*x+1)+2.2*z)));

  // A clubbed protein, or its splintered stump. Six sides make a trimer.
  function spike(root,direction,length,girth,{skin,chitin,horn},broken=false) {
    const profile=[[-.07,.056*girth,chitin],[.03,.029*girth,tone(skin,.7)]];
    if (broken) profile.push([length*.55,.022*girth,thin(horn),.02],[length*.5,0,lumen]);
    else profile.push([length*.72,.018*girth,thin(horn)],[length-.012,.05*girth,tone(horn,.7)],
      [length+.043*girth,.058*girth,horn],[length+.075*girth,0,tone(horn,1.2)]);
    lathe(root,direction,profile,6,3,.27);
  }

  // A vesicle whose torn mouth opens on a dark lumen.
  function vesicle(root,direction,length,r,{skin,chitin,horn},n=12) {
    lathe(root,direction,[[-.12,.62*r,chitin],[.12*length,.74*r,chitin],[.45*length,r,skin],
      [.78*length,.82*r,tone(skin,.8)],[length,.76*r,thin(horn),.05*r],
      [length-.02,.6*r,tone(skin,.4),.05*r],[.72*length,.55*r,lumen],[.36*length,.38*r,lumen],
      [.3*length,0,lumen]],n,3,.06);
  }

  // Every pathogen has a pitted, wrinkled membrane, clubbed proteins and the
  // same jawed lance. Each strain then grows its own capsid and silhouette.
  function germ({size:[width,height,depth],look,spark,relief,pits,spikes,grow}) {
    const {skin,chitin,horn}=look;
    const holes=pits.map(([x,y,z,w,deep])=>{ const d=hypot(x,y,z); return [x/d,y/d,z/d,w,deep]; });
    function membrane(x,y,z) {
      const furrow=relief(x,y,z), tear=1+.13*sin(9*x+7*y-4*z)+.09*sin(13*y-11*x);
      let lift=furrow, hollow=0;
      for (const [px,py,pz,w,deep] of holes) {
        const d=hypot(x-px,y-py,z-pz)/w*tear, open=exp(-1.4*d**4);
        hollow=max(hollow,open);
        lift+=.075*exp(-((3*d-3.9)**2))-deep*open;
      }
      return [1+lift,furrow,hollow];
    }
    function on(x,y,z) {
      const d=hypot(x,y,z), [scale]=membrane(x/d,y/d,z/d);
      return [width*scale*x/d,height*scale*y/d,depth*scale*z/d];
    }
    surface(54,34,hull,(a,j,t)=>{
      const p=.0002+(PI-.0004)*t, r=sin(p), x=r*cos(a), y=-cos(p), z=-r*sin(a);
      const [scale,furrow,hollow]=membrane(x,y,z);
      const mottle=.1*sin(3.1*x-2*z+1)*sin(4*y+z);
      const pigment=max(.3,min(1.45,.84+5*furrow+mottle));
      const paint=[0,1,2].map(k=>skin[k]*pigment*(1-hollow)+lumen[k]*hollow);
      return [width*scale*x,height*scale*y,depth*scale*z,[...paint,1-.3*hollow]];
    },around((width+depth)/2),max(1,Math.round(PI*height*texelDensity)));

    for (const [x,y,z,i] of directions(spikes.count)) {
      if (membrane(x,y,z)[2]>.12) continue;
      const direction=[x/width+.3*sin(i*67),y/height+.3*sin(i*31),z/depth+.3*sin(i*17)];
      spike(on(x,y,z),direction,spikes.length*(.78+.4*random(i)),spikes.girth,look,i%7===3);
    }
    grow(look,on);

    // Swollen pressure chamber and segmented collar feeding three recurved
    // jaws. All five launch axes and tips coincide with the simulated bore.
    const x=boreX,y=boreY;
    tube([[.44,-.12,-.76,0],[.54,-.19,-.65,.165],[.57,-.24,-.32,.272,tone(skin,.6)],
      [x,y,.27,.29,tone(skin,.5)],[x,y,.58,.249],[x,y,.83,.128],[x,y,1.32,.093]],chitin,16,gun);
    barrel(x,y,.802,.705,.108,graphite,gun,14);
    for (let i=0;i<6;i++) {
      const a=tau*i/6, dx=cos(a),dy=sin(a);
      function ray(z,r,b,paint) { return [x+dx*r,y+dy*r,z,b,paint]; }
      tube([ray(-.68,.087,0),ray(-.49,.224,.047),ray(-.19,.256,.036),
        ray(.368,.27,.043),ray(.599,.246,.033),ray(.879,.133,0)],tone(skin,.8),6,gun);
      if (!(i%2)) tube([ray(.399,.163,.112),ray(.68,.204,.106),ray(.94,.161,.076,skin),
        ray(1.21,.191,.061,horn),ray(1.422,.164,.04,horn),ray(1.56,.096,0,horn)],chitin,8,gun);
    }
    for (let i=0;i<3;i++) barrel(x,y,.861+i*.16,.075,.168-i*.012,i%2?steel:graphite);
    barrel(x,y,1.408,.13,.123,steel);
    barrel(x,y,1.528,.022,.066,spark);
  }

  function runner({skin,chitin,horn}) {
    // A mane of long, clubbed fibres lies back along the bullet-shaped capsid.
    for (let i=0;i<9;i++) {
      const a=-.38+(PI+.76)*i/8, x=cos(a), y=sin(a), k=.9+.2*random(i), s=.06*sin(i*5);
      const hair=(r,z,w,c)=>[x*r*k-y*s*r,y*r*k+x*s*r,z,w,c];
      tube([hair(.36,.3,.075),hair(.58,.14,.05,skin),hair(.74,-.16,.034,skin),
        hair(.84,-.52,.026,thin(horn)),hair(.88,-.84,.022,thin(horn)),
        hair(.89,-.9,.05,horn),hair(.89,-.98,.043,horn),hair(.88,-1.02,0,horn)],chitin,6);
    }
    for(let i=-2;i<=2;i++){
      const path=[];
      for(let j=0;j<=10;j++){
        const t=j/10;
        path.push([i*(.15+.16*t)+.054*sin(i+6*t),-.32-t*(.92-.06*i*i),
          -.15-.83*t*t+.084*sin(i*3+7*t),.085*(1-t)**.8+(j===9?.03:0),j>5?thin(horn):skin]);
      }
      tube(path,skin,6,filament);
    }
  }

  function spitter(look,on) {
    // An uneven cluster of secretory vesicles, each torn open at its mouth.
    for (const [x,y,z,length,r] of [[-.85,.5,-.12,.52,.3],[.72,.72,-.2,.44,.25],
      [-.2,.95,-.3,.36,.22],[-.93,-.28,.2,.33,.19],[.3,.62,-.75,.4,.25],
      [-.55,-.1,-.85,.38,.23],[-.42,.8,.5,.22,.14]]) {
      vesicle(on(x,y,z),[x,y+.12,z],length,r,look);
    }
    // Strands of mucoprotein hang from the ventral membrane.
    for (let i=0;i<5;i++) {
      const x=-.42+.21*i, z=.16*sin(i*4), drop=.68+.2*random(i+9), strand=[];
      for (let j=0;j<=7;j++) {
        const t=j/7;
        strand.push([x*(1+.35*t)+.045*sin(i*2+5*t),-.42-drop*t,z-.24*t*t,
          j===7?0:.07*(1-t)**1.6+.016+(j===6?.026:0),j<2?look.chitin:thin(look.skin)]);
      }
      tube(strand,look.skin,6,filament);
    }
  }

  function stalker({skin,chitin,horn}) {
    // Jointed tail fibres of a phage, folded forwards around the capsid.
    for(const s of [-1,1])for(let j=0;j<5;j++){
      const a=1.28-j*.63+.05*sin(j*7+s), x=s*cos(a), y=sin(a), k=.95+.1*random(j+5*s);
      const leg=(r,z,w,c)=>[x*r*k,y*r*k,z,w,c];
      tube([leg(.45,-.2,.12),leg(.62,-.3,.072,skin),leg(.88,-.42,.05,thin(skin)),
        leg(1.08,-.46,.083,chitin),leg(1.14,-.38,.079,chitin),leg(1.13,-.24,.046,skin),
        leg(1.1,.1,.036,thin(horn)),leg(1.01,.42,.029,thin(horn)),leg(.84,.68,0,horn)],chitin,7);
      tube([leg(1.1,-.4,.05),leg(1.2,-.58,.026,horn),leg(1.17,-.74,0,horn)],chitin,5);
    }
  }

  function brute({skin,chitin,horn},on) {
    // Heavy hollow capsomers armour the whole membrane like barnacles.
    for (const [x,y,z,i] of directions(34)) {
      const r=.2+.055*random(i), h=.17+.08*random(i+50);
      lathe(on(x,y,z),[x,y,z],[[-.16,1.28*r,chitin],[.02,1.24*r,chitin],[.55*h,1.08*r,tone(skin,.75)],
        [h,.82*r,skin,.014],[h+.01,.62*r,horn,.014],[.7*h,.42*r,lumen],[.12*h,.3*r,lumen],
        [.08*h,0,lumen]],6);
    }
  }

  function apex({skin,chitin,horn},on) {
    // A corona of oversized trimeric spikes rises from the crimson membrane.
    for (let i=-3;i<=3;i++) {
      const a=i*.42, x=sin(a), y=cos(a), z=.22*sin(i*2.1)-.06, h=.5-.05*(i%2!==0);
      const g=1-.07*Math.abs(i);
      lathe(on(x,y,z),[x,y,z],[[-.1,.17*g,chitin],[.05,.09*g,tone(skin,.6)],[.52*h,.055*g,thin(skin)],
        [h-.1,.066*g,skin],[h-.03,.15*g,tone(skin,1.1)],[h+.05,.175*g,skin],
        [h+.1,.12*g,horn],[h+.085,.05*g,lumen],[h+.03,0,lumen]],9,3,.3);
    }
    for (const [x,y,z] of [[-.9,-.35,.3],[-.62,-.3,-.75],[.5,-.2,-.85],[-.1,.3,-1],[-.35,-.92,-.1]]) {
      lathe(on(x,y,z),[x,y,z],[[-.1,.12,chitin],[.04,.062,skin],[.2,.043,thin(skin)],
        [.27,.105,skin],[.33,.12,skin],[.37,.08,horn],[.355,0,lumen]],6,3,.3);
    }
    for(const s of [-1,1]){
      tube([[s*.43,-.29,.22,.13,chitin],[s*.59,-.54,.37,.11,skin],
        [s*.52,-.73,.51,.07,horn],[s*.27,-.89,.61,0,horn]],horn,8);
    }
  }

  function mutant(look,on) {
    // Black horns have split the membrane into a ragged, hooked fan.
    const {skin,chitin,horn}=look;
    for(let i=-3;i<=3;i++){
      const a=i*.46+.04*sin(i*5), x=sin(a), y=cos(a), reach=2.65-.14*(i%2!==0);
      const spine=(r,z,w,c)=>[x*r,y*r,z,w,c];
      tube([spine(1.03,-.3,.41,tone(skin,.6)),spine(1.4,-.36,.33,skin),spine(1.6,-.33,.25,chitin),
        spine(1.83,-.26,.23,chitin),spine(reach-.43,-.08,.15,chitin),
        spine(reach-.14,.27,.085,horn),spine(reach,.64,0,horn)],chitin,9);
      // Thorns along the outer edge break the clean curve.
      for (const [r,z] of [[1.72,-.42],[2.05,-.27]]) {
        lathe([x*r,y*r,z],[x*.35,y*.35,-1],[[-.04,.09,chitin],[.12,.05,chitin],[.33,0,horn]],5);
      }
    }
    // A torn throat, ringed by uneven fangs, gapes above the lance.
    const [cx,cy,cz]=[-.33,.5,1.12];
    for(let i=0;i<11;i++){
      const a=tau*i/11, x=cos(a), y=sin(a), k=.82+.42*random(i+3);
      const fang=(r,z,w,c)=>[cx+x*r,cy+y*r,cz+z-(r>.4?.18*Math.abs(x):0),w,c];
      tube([fang(.69,-.14,.125,skin),fang(.65,.08,.095,tone(skin,.6)),
        fang(.54,.08+.17*k,.058,horn),fang(.35,.08+.3*k,0,horn)],horn,6);
    }
    for (const [x,y,z,length,r] of [[-.95,.12,.25,.42,.27],[.92,.38,.12,.4,.28],[-.8,-.5,-.35,.46,.3],
      [.55,.62,-.62,.44,.3],[-.35,.5,-.85,.5,.34],[.6,-.35,-.75,.4,.25]]) {
      vesicle(on(x,y,z),[x,y,z],length,r,look,10);
    }
    for(const s of [-1,1]){
      // A split lower jaw flares open on firing. Teeth follow the same hinge.
      tube([[s*.89,-.56,.55,.33,skin],[s*1.39,-.71,.76,.35,tone(skin,.7)],
        [s*1.59,-1.07,.98,.25],[s*1.45,-1.43,1.2,.19],
        [s*1.06,-1.56,1.45,.11,horn],[s*.57,-1.31,1.7,0,horn]],chitin,11,jaw);
      for(let j=0;j<4;j++){
        const x=s*(1.27+.03*j), y=-.62-.24*j, z=.9+.13*j, k=.85+.4*random(j+s);
        tube([[x,y,z,.115,chitin],[x*.88,y+.03,z+.16*k,.075],[x*.7,y+.14,z+.31*k,0]],horn,6,jaw);
      }
      for(let j=0;j<3;j++){
        const tail=[];
        for(let k=0;k<=10;k++){
          const t=k/10;
          tail.push([s*(.32+.42*j+.23*sin(t*5+j)),-.82-t*(1.25-.1*j),
            -.48-t*t*1.13,.18*(1-t)**1.2,k>6?thin(skin):k<3?chitin:tone(skin,.8)]);
        }
        tube(tail,skin,7,filament);
      }
    }
  }

  function muzzle(x,y,z,joint,fire) {
    const core=[11,6.3,2.8,2];
    tube([[x,y,z,0],[x,y,z+.09,.123],[x,y,z+.2,.092,fire],[x,y,z+.62,0,fire]],core,9,joint);
    for (let i=0;i<6;i++) {
      const a=tau*i/6, r=.264+.078*sin(i*2);
      tube([[x,y,z+.036,.052],[x+.11*cos(a),y+.11*sin(a),z+.119,.046],
        [x+r*cos(a),y+r*sin(a),z+.24,0,fire]],core,5,joint);
    }
  }

  function turret() {
    // Fixed tripod, bearing and rotating yoke. The origin is the pitch axle.
    const floor=-turretHeight;
    for(let i=0;i<3;i++){
      const a=tau*i/3, x=sin(a), z=cos(a);
      tube([[x*.1,-.61,z*.1,.148],[x*.39,-.76,z*.39,.105,ceramic],
        [x*.64,floor+.09,z*.64,.083]],steel,8,pedestal);
      barrel(x*.64,floor,z*.64,.124,.153,graphite,pedestal,8,true);
      barrel(x*.64,floor+.12,z*.64,.036,.126,steel,pedestal,8,true);
    }
    barrel(0,-.84,0,.46,.19,steel,pedestal,12,true);
    barrel(0,-.56,0,.15,.27,graphite,pedestal,16,true);
    barrel(0,-.414,0,.022,.275,cyan,pedestal,16,true);
    barrel(0,-.36,0,.16,.36,steel,hull,16,true);
    plate(0,0,-.05,.55,.46,.71,graphite);
    plate(0,0,-.41,.37,.21,.047,ceramic);
    plate(0,0,-.44,.26,.072,.026,cyan);
    for(const s of [-1,1]){
      plate(s*.33,-.09,0,.107,.47,.32,ceramic,hull);
      plate(s*.39,0,0,.036,.138,.138,steel,hull);
      // Forked antibody rails around the central emitter.
      tube([[s*.14,0,.23,.11],[s*.14,0,.52,.093],
        [s*.27,0,.72,.084],[s*.27,0,.94,.081]],ceramic,8,gun);
      barrel(s*.27,0,.91,.102,.093,steel);
      barrel(s*.27,0,1.01,.041,.072,cyan);
    }
    barrel(0,0,.24,.47,.142,steel);
    barrel(0,0,.7,.23,.092,cyan);
    barrel(0,0,.92,.146,.123,graphite);
    barrel(0,0,1.06,turretReach-1.06,.086,cyan);
    muzzle(0,0,turretReach,turretFlash,cyan);
  }

  function charge() {
    const warning=[2.8,.075,.012,2], enamel=[.23,.105,.022,0];
    function drum(y,h,r,c,n=16) { barrel(0,y,0,h,r,c,hull,n,true); }
    drum(.016,.129,.601,graphite,12);
    drum(.123,.054,.555,enamel,12);
    drum(.165,.108,.507,steel,12);
    drum(.247,.351,.309,warning,24);
    drum(.328,.056,.33,graphite);
    drum(.515,.126,.397,graphite);
    drum(.598,.053,.365,steel);
    drum(.644,.052,.258,warning);
    drum(.688,.039,.179,graphite);
    drum(.72,.025,.117,warning);
    for (let i=0;i<6;i++) {
      const a=tau*i/6, x=cos(a), z=sin(a);
      tube([[.47*x,.154,.47*z,.087],[.427*x,.268,.427*z,.079],
        [.364*x,.535,.364*z,.057],[.312*x,.639,.312*z,.038]],steel,8);
      barrel(.484*x,.214,.484*z,.081,.053,graphite,hull,8,true);
    }
  }

  // Small lobed leukocytes and thorny spores share the squad material pass.
  function hunter(spore) {
    const shell=spore?[.1,.12,.035,1]:[.3,.31,.33,1];
    const core=thin(spore?[.27,.21,.09]:[.36,.37,.41]);
    surface(32,20,hull,(a,j,t)=>{
      const p=.0002+(PI-.0004)*t, r=sin(p);
      const x=r*cos(a), y=-cos(p), z=-r*sin(a);
      const fold=sin(9*x+4*z)*cos(8*y-2*x)+.85*cos(7*z+4*y);
      const h=.41+.034*fold;
      return [x*h,h*y,h*z,tone(shell,.8+.27*fold)];
    },2,1);
    for(let k=0;k<18;k++){
      const y=(k+.5)/9-1,r=Math.sqrt(1-y*y),x=r*cos(2.4*k),z=r*sin(2.4*k);
      const l=spore?.59:.456;
      tube([[.31*x,.31*y,.31*z,.09],[.405*x,.405*y,.405*z,.073],
        [l*x,l*y,l*z,spore?.025:.041,k%3?core:shell],
        [(l+.02)*x,(l+.02)*y,(l+.02)*z,0,core]],shell,7);
    }
    for(let j=0;j<4;j++){
      const a=j*PI/2;
      tube([[.22*cos(a),.22*sin(a),-.22,.087],[.29*cos(a),.29*sin(a),-.46,.047,core],
        [.21*cos(a),.21*sin(a),-.74,0,core]],shell,7);
    }
  }

  // The mutant replaces the last Germ, so both Apex variants precede equipment.
  const parts=[];
  function model(build,armed=false) {
    const first=indices.length;
    build();
    if (armed) muzzle(boreX,boreY,boreZ,flash,[4,.75,.062,2]);
    parts.push({first,count:indices.length-first});
  }
  model(blood,true);
  const look=(skin,chitin,horn)=>({skin:[...skin,1],chitin:[...chitin,1],horn:[...horn,1]});
  // Rhabdovirus: a ribbed bullet.
  model(()=>germ({size:[.49,.57,.78],look:look([.112,.126,.043],[.032,.039,.013],[.33,.32,.15]),spark:amber,
    relief:(x,y,z)=>.036*sin(13*z+2*Math.atan2(y,x))+.7*wrinkles(x,y,z),
    pits:[[-.62,.42,.66,.27,.3],[.22,.86,.45,.18,.22],[-.3,-.6,.74,.2,.24],[-.85,-.1,-.5,.27,.26]],
    spikes:{count:38,length:.14,girth:.85},grow:runner}),true);
  // An exhausted host membrane swollen with secretory vesicles.
  model(()=>germ({size:[.58,.66,.61],look:look([.034,.112,.11],[.009,.034,.037],[.16,.31,.27]),spark:cyan,
    relief:(x,y,z)=>1.35*wrinkles(x,y,z),
    pits:[[-.45,.2,.87,.24,.28],[-.05,-.58,.81,.33,.3],[.15,.5,.85,.15,.2],[.35,-.5,-.79,.3,.26]],
    spikes:{count:32,length:.17,girth:.9},grow:spitter}),true);
  // An icosahedral phage with soft, worn capsid edges.
  const flats=[], golden=(1+Math.sqrt(5))/2;
  for(const a of [-1,1])for(const b of [-1,1]){
    flats.push([a,b,1],[a,b,-1],[0,a/golden,b*golden],[a/golden,b*golden,0],[a*golden,0,b/golden]);
  }
  const facets=(x,y,z)=>.93/flats.reduce((d,[a,b,c])=>max(d,(a*x+b*y+c*z)/Math.sqrt(3)),0)-1;
  model(()=>germ({size:[.62,.65,.66],look:look([.094,.053,.127],[.026,.014,.042],[.34,.25,.38]),
    spark:[.62,.08,1.6,2],relief:(x,y,z)=>.95*facets(x,y,z)-.035+.3*wrinkles(x,y,z),
    pits:[[-.36,.52,.78,.2,.3],[-.8,-.3,.5,.17,.25],[.1,-.75,.65,.16,.22],[.4,.4,-.82,.24,.28]],
    spikes:{count:24,length:.1,girth:.8},grow:stalker}),true);
  // A capsid crusted with open capsomers.
  model(()=>germ({size:[.78,.79,.72],look:look([.225,.084,.03],[.052,.021,.011],[.39,.23,.12]),spark:amber,
    relief:wrinkles,pits:[],spikes:{count:21,length:.3,girth:1.05},grow:brute}),true);
  model(()=>germ({size:[.7,.69,.67],look:look([.205,.021,.03],[.05,.006,.012],[.4,.27,.2]),
    spark:[1.7,.045,.09,2],relief:(x,y,z)=>1.15*wrinkles(x,y,z),
    pits:[[-.5,.12,.85,.31,.33],[.12,.66,.74,.2,.24],[-.2,-.62,.76,.17,.22],[.6,.3,-.74,.28,.28]],
    spikes:{count:32,length:.18,girth:1},grow:apex}),true);
  model(()=>germ({size:[1.55,1.58,1.29],look:look([.092,.009,.013],[.017,.007,.009],[.29,.17,.13]),
    spark:[2.2,.06,.05,2],relief:(x,y,z)=>1.7*wrinkles(x,y,z)+.03*sin(12*y+7*x)*sin(11*z-6*x),
    pits:[[-.21,.3,.93,.4,.5],[-.78,-.15,.6,.2,.26],[.45,.75,.48,.21,.26],[-.2,-.72,.66,.24,.28],
      [-.72,.68,.1,.2,.24],[.2,.2,-.96,.33,.3]],
    spikes:{count:46,length:.3,girth:1.9},grow:mutant}),true);
  model(charge);
  model(()=>hunter(false));
  model(()=>hunter(true));
  model(turret);
  // WebGL2 reserves the all-ones index for primitive restart.
  const wide=vertices.length/stride>65535;
  const elements=wide?new Uint32Array(indices):new Uint16Array(indices);
  const indexType=wide?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT;
  for(const part of parts)part.offset=part.first*elements.BYTES_PER_ELEMENT;
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,elements,gl.STATIC_DRAW);
  let offset=0;
  for (const [i,size] of [3,3,4,3].entries()) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,size,gl.FLOAT,false,4*stride,4*offset);
    offset+=size;
  }
  gl.bindVertexArray(null);
  return {parts,vao,indexType};
}

// Instance arrays are packed by model. Body banking and gun elevation live in
// different frames: the bore must stay on the shot direction during a strafe.
// The shadow pass collapses the muzzle flashes, which cast light instead.
const vertex=cast=>`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 paint;
layout(location=3) in vec3 detail;
uniform mat4 vp;
uniform int first;
uniform vec4 pose[${capacity}], aim[${capacity}], lean[${capacity}], action[${capacity}];
uniform vec4 warm[${capacity}], cool[${capacity}]; // direction times power
uniform mat4 lightVp;
flat out vec4 warmth;
flat out vec3 chill;
out vec3 shadowPoint;
out vec3 world, N;
out vec2 uv;
out vec4 surfaceColor;
flat out vec3 response;
out vec3 body;
flat out int who;
vec2 rotatePair(vec2 p,vec2 sc) { return p*sc.y + vec2(-p.y,p.x)*sc.x; }
void main(){
  int i=first+gl_InstanceID;
  vec4 origin=pose[i], fx=action[i];
  vec3 p=position, n=normal;
  body=position;who=i;
  uv=detail.xy;
  surfaceColor=paint;
  response=vec3(fx.xy,max(0.,origin.w));
  if (origin.w<0.) {
    if (paint.w>1.5) surfaceColor.rgb*=fx.w;
  } else {
    vec4 dir=aim[i], bank=lean[i];
    if (detail.z==${gun}. || detail.z==${flash}. || detail.z==${turretFlash}.) {
      if (detail.z!=${gun}.) {
        vec3 tip=detail.z==${turretFlash}. ? vec3(0.,0.,${turretReach}) : vec3(${boreX},${boreY},${boreZ});
        p=tip+(p-tip)*${cast?'0.':'fx.y'};
      }
      p.z-=fx.y*.093;
      p.yz=rotatePair(p.yz,dir.zw);
      n.yz=rotatePair(n.yz,dir.zw);
    } else {
      if (detail.z==${filament}.) {
        float drag=smoothstep(.51,1.32,-p.y);
        float wave=fx.z*3.+p.y*5.+p.x*3.;
        p.xz+=drag*vec2(.116*sin(wave)-1.24*bank.z,.104*cos(wave)-2.*bank.x);
      } else if (detail.z==${jaw}.) {
        const vec2 pivot=vec2(-.56,.55);
        float opening=.13*fx.w+.46*fx.y;
        vec2 sc=vec2(sin(opening),cos(opening));
        p.yz=pivot+rotatePair(p.yz-pivot,sc);
        n.yz=rotatePair(n.yz,sc);
      }
      if (paint.w>.6 && paint.w<1.5) p*=1.+fx.w*.014;
      p.xy=rotatePair(p.xy,bank.zw);
      n.xy=rotatePair(n.xy,bank.zw);
      p.yz=rotatePair(p.yz,bank.xy);
      n.yz=rotatePair(n.yz,bank.xy);
    }
    if (detail.z!=${pedestal}.) {
      p.xz=rotatePair(p.xz,dir.xy);
      n.xz=rotatePair(n.xz,dir.xy);
    }
    vec3 squash=mix(vec3(1.),vec3(.86,.155,.86),origin.w);
    p*=squash;
    n/=squash;
  }
  world=p+origin.xyz;
  N=n;
  warmth=warm[i];chill=cool[i].xyz;
  // Step off the surface so grazing faces do not shadow themselves.
  shadowPoint=(lightVp*vec4(world+normalize(n)*.045,1.)).xyz*.5+.5;
  gl_Position=vp*vec4(world,1.);
}`;

const castFragment=`#version 300 es
precision mediump float;
void main(){}`;

const fragment=`#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 world, N;
in vec2 uv;
in vec4 surfaceColor;
in vec3 shadowPoint;
flat in vec3 response;
flat in vec4 warmth; // direction times power, share that comes from fire
flat in vec3 chill;
in vec3 body;
flat in int who;
uniform vec4 wounds[${capacity*4}]; // direction from the body centre, angular size
uniform vec4 flash;
uniform vec3 flashTint;
uniform sampler2D membrane;
uniform sampler2DShadow shadowMap;
uniform vec2 shadowing; // on, map depth per world unit
uniform int quality;
uniform vec3 eye;
uniform float gain;
out vec4 result;

const vec2 taps[8]=vec2[8](vec2(-.35,.2),vec2(.75,-.6),vec2(-.7,-.75),vec2(.55,.9),
  vec2(-1.45,.35),vec2(1.6,.25),vec2(.05,-1.55),vec2(-.45,1.6));
vec3 V, n, albedo, F0, depths;
float NV, alpha, metal, wetness, thinness;

// Wrapped diffuse bleeds past the terminator; a tight GGX lobe is the film of
// plasma. Light powers are already divided by pi.
vec3 shade(vec3 L){
  float nl=dot(n,L), lit=max(nl,0.), a2=alpha*alpha;
  vec3 H=normalize(L+V);
  float nh=max(dot(n,H),0.), f=1.-max(dot(V,H),0.);
  float q=nh*nh*(a2-1.)+1., f2=f*f;
  float lobe=a2/(q*q)*lit*.5/max(mix(2.*lit*NV,lit+NV,alpha),.03);
  vec3 F=F0+(1.-F0)*f2*f2*f;
  float wrap=max(0.,(nl+.36)/1.36);
  vec3 diffuse=mix(albedo*wrap*wrap+depths*wrap*(1.-lit)*.22,albedo*lit*.55,metal);
  return diffuse+F*min(lobe,28.)*wetness;
}
// Light arriving from behind leaks through thin membrane and proteins.
vec3 leak(vec3 L){
  float t=max(0.,dot(V,-normalize(L+n*.38)));
  return depths*t*t*t*thinness;
}
float keyVisibility(vec3 L,vec3 facet){
  if(shadowing.x<.5 || any(greaterThan(abs(shadowPoint-.5),vec3(.499)))) return 1.;
  float slope=1.-clamp(dot(facet,L),0.,1.);
  float reference=shadowPoint.z-shadowing.y*(.015+.07*slope);
  vec2 texel=1./vec2(textureSize(shadowMap,0));
  int count=quality<1?1:quality<2?4:8;
  float sum=0.;
  for(int i=0;i<count;i++) sum+=textureLod(shadowMap,vec3(shadowPoint.xy+taps[i]*texel,reference),0.);
  return sum/float(count);
}
void main(){
  V=eye-world;
  float distanceToEye=length(V);
  V/=distanceToEye;
  vec3 color=surfaceColor.rgb;
  // Derivatives and mip selection must stay outside the material branches.
  vec3 facet=normalize(N);
  vec4 texel=texture(membrane,uv);
  vec4 grain=vec4(.5,.5,.39,.8);
  if(quality>0) grain=texture(membrane,uv*4.+vec2(.37,.61));
  vec3 across=cross(dFdy(world),facet), along=cross(facet,dFdx(world));
  vec2 ux=dFdx(uv), uy=dFdy(uv);
  vec3 T=across*ux.x+along*uy.x, B=across*ux.y+along*uy.y;
  float stretch=max(dot(T,T),dot(B,B));
  stretch=stretch>1e-24?inversesqrt(stretch):0.;
  // Curvature within a pixel widens the highlight instead of sparkling.
  vec3 bendX=dFdx(facet), bendY=dFdy(facet);
  float spread=min(.16,.3*(dot(bendX,bendX)+dot(bendY,bendY)));
  if (surfaceColor.w<1.5) {
    float tissue=step(.5,surfaceColor.w);
    float cavity=tissue*(1.-smoothstep(.7,.98,surfaceColor.w));
    float stalk=tissue*smoothstep(1.,1.25,surfaceColor.w);
    metal=1.-tissue;
    vec2 slope=(texel.rg-.5)*mix(.8,3.1,tissue)+(grain.rg-.5)*mix(1.1,2.4,tissue);
    n=normalize(facet+(T*slope.x+B*slope.y)*stretch);
    float pigment=texel.a*.62+grain.a*.38;
    float occlusion=min(1.,pigment*pigment*1.5);
    float rough=.33+1.7*(texel.b-.39)+1.1*(grain.b-.39);
    albedo=color*(.2+.8*occlusion);
    if (tissue>0.) {
      vec3 outward=normalize(body);
      float injury=0., margin=0.;
      for(int j=0;j<4;j++){
        vec4 w=wounds[who*4+j];
        if(w.w<=0.)continue;
        float d=(1.-dot(outward,w.xyz))/w.w+.2+(texel.a-.8)*1.6+(grain.a-.8)*1.1+(texel.r-.5)*.9;
        injury=max(injury,1.-smoothstep(.3,.8,d));
        margin=max(margin,smoothstep(.45,.85,d)*(1.-smoothstep(.85,1.3,d)));
      }
      // Torn membrane over a dark, wet interior.
      albedo=mix(albedo,color*.07+vec3(.03,.0015,.003),injury*.95);
      albedo*=(1.-.55*margin)*(1.-.75*cavity);
      n=normalize(n+vec3(texel.rg-.5,grain.r-.5)*injury*3.);
      rough=mix(rough,.21,max(max(injury,margin*.6),cavity*.7));
    } else {
      // Worn high spots shine through a matt finish stained with dried plasma.
      float wear=smoothstep(.42,.49,texel.b*.5+grain.b*.5+(texel.r-.5)*.35);
      float grime=1.-smoothstep(.67,.8,pigment);
      albedo=mix(albedo,vec3(.23,.215,.2),wear*.6);
      albedo=mix(albedo,vec3(.035,.014,.009),grime*.7);
      rough=.43-.13*wear+.3*grime;
      occlusion=mix(occlusion,1.,.5);
    }
    rough=clamp(rough,.19,.85);
    alpha=min(1.,sqrt(rough*rough*rough*rough+spread));
    NV=max(dot(n,V),.04);
    float edge=1.-clamp(dot(facet,V),0.,1.);
    F0=mix(vec3(.036),albedo*1.5+.015,metal);
    wetness=occlusion*(1.-.6*cavity);
    float peak=max(max(albedo.r,albedo.g),max(albedo.b,.004));
    depths=albedo*(.5+1.7*albedo/peak);
    thinness=tissue*(1.-cavity)*(.12+.75*edge*edge+.95*stalk);

    float red=length(warmth.xyz), blue=length(chill);
    vec3 key=normalize(vec3(-.4,.88,-.3));
    vec3 warmL=normalize(warmth.xyz+vec3(0.,.001,0.)), coolL=normalize(chill+vec3(0.,.001,0.));
    vec3 warmColor=mix(vec3(1.,.77,.63),vec3(1.,.36,.08),warmth.w)*red*.68;
    vec3 coolColor=vec3(.32,1.1,1.64)*blue*.45;
    vec3 keyColor=vec3(1.18,1.04,.88);
    float visible=keyVisibility(key,facet);
    // Dim bounce from wet red tissue below and hazy vault above.
    float room=.75+.09*(red+blue);
    vec3 below=vec3(.075,.026,.024)*room, above=vec3(.15,.15,.165)*room;
    color=albedo*mix(below,above,n.y*.5+.5)*(1.-.5*metal);
    vec3 mirror=mix(below,above*2.2,smoothstep(-.25,.85,reflect(-V,n).y));
    float sheen=edge*edge*edge*edge;
    color+=mirror*(F0+(1.-F0)*sheen*.34*(1.-rough))*wetness;
    color+=(shade(key)*visible+leak(key)*(.3+.7*visible))*keyColor;
    color+=(shade(warmL)+leak(warmL))*warmColor;
    color+=(shade(coolL)+leak(coolL))*coolColor;
    color+=vec3(1.,.37,.085)*response.y*response.y*(albedo*.9+.045*edge);
    color*=(.45+.55*occlusion)*(.52+.48*smoothstep(0.,.95,world.y));
    if(flash.w>0.){
      vec3 l=flash.xyz-world;
      float d2=dot(l,l);
      l/=sqrt(d2+.01);
      color+=flashTint*flash.w*(shade(l)+leak(l))/(1.+.16*d2);
    }
  }
  color*=1.-.86*response.z;
  color+=vec3(.27,.06,.04)*response.x*response.x;
  float haze=1.-exp(-.012*max(distanceToEye-5.,0.));
  result=vec4(mix(color,vec3(.1,.028,.031),haze)*gain,0.);
}`;

const shadowVertex=`#version 300 es
uniform mat4 vp;
uniform vec4 pose[${capacity}];
uniform int bossInstance;
out vec2 local;
flat out float collapse;
void main(){
  vec4 center=pose[gl_InstanceID];
  collapse=center.w;
  local=vec2((gl_VertexID&1)*2-1,(gl_VertexID>>1)*2-1);
  vec2 size=collapse<0.?vec2(1.94):mix(vec2(1.59,1.46),vec2(1.24),collapse);
  if(gl_InstanceID==bossInstance) size*=2.;
  vec2 p=center.xz+local*size;
  gl_Position=vp*vec4(p.x,.024,p.y,1.);
}`;
const shadowFragment=`#version 300 es
precision highp float;
in vec2 local;
flat in float collapse;
uniform float lamp, strength;
out vec4 result;
void main(){
  float r2=dot(local,local);
  float falloff=max(0.,1.-r2);
  if(collapse<0.) {
    result=vec4(vec3(.52,.026,.004)*lamp*falloff*falloff*falloff,.63*max(0.,1.-7.*r2));
  } else {
    result=vec4(0.,0.,0.,falloff*falloff*(.55+.26*collapse)*strength);
  }
}`;

export function createActors(gl,gain) {
  const models=makeMeshes(gl);
  const shadow=program(gl,shadowVertex,shadowFragment);
  const colour=program(gl,vertex(false),fragment), depth=program(gl,vertex(true),castFragment);
  const {p,u}=colour;
  const pose=new Float32Array(4*capacity), aim=new Float32Array(4*capacity);
  const lean=new Float32Array(4*capacity), action=new Float32Array(4*capacity);
  const fallAt=new Float64Array(players).fill(-1);
  const bank=new Float32Array(2*players);
  const wounds=new Float32Array(16*capacity);
  const instances=new Uint8Array(models.parts.length);
  const warm=new Float32Array(4*capacity), cool=new Float32Array(4*capacity);
  const room=new Float32Array(8), dark=new Float32Array(4);
  let lastTime=0, count=0, bossInstance=-1, pulse=0;
  gl.useProgram(p);
  gl.uniform1i(u.membrane,0);
  gl.uniform1i(u.shadowMap,4);
  gl.uniform1f(u.gain,gain);

  // Room pools and nearby fires reach each actor as two directional moments.
  function illuminate(view) {
    const {fires}=view;
    for (let k=0;k<4*count;k+=4) {
      const x=pose[k], y=pose[k+1], z=pose[k+2];
      roomLight(x,z,room);
      let wx=room[0]*room[3], wy=room[1]*room[3], wz=room[2]*room[3], burning=0;
      for (let j=0;j<16;j+=4) {
        if (!fires[j+3]) continue;
        const dx=fires[j]-x, dy=fires[j+1]-y, dz=fires[j+2]-z, d2=dx*dx+dy*dy+dz*dz;
        // Reach zero smoothly before another fire can take the slot.
        const power=fires[j+3]*max(0,1-d2/256)**2/(1+.16*d2), inv=power/Math.sqrt(d2+.01);
        wx+=dx*inv; wy+=dy*inv; wz+=dz*inv; burning+=power;
      }
      // Opposed sources partly cancel, but never lose most of their energy.
      const total=room[3]+burning, length=hypot(wx,wy,wz);
      const scale=length>0?max(length,.6*total)/length:0;
      warm[k]=wx*scale; warm[k+1]=wy*scale; warm[k+2]=wz*scale;
      warm[k+3]=total>0?burning/total:0;
      cool[k]=room[4]*room[7]; cool[k+1]=room[5]*room[7]; cool[k+2]=room[6]*room[7];
      if (view.index<0) {
        // Studio rim behind the menu lineup, high and to one side.
        const dx=x-view.x, dz=z-view.z, d=hypot(dx,dz);
        cool[k]+=1.5*(dx-.55*dz)/d; cool[k+1]+=1; cool[k+2]+=1.5*(dz+.55*dx)/d;
      }
    }
  }

  function render(pass,matrix) {
    gl.useProgram(pass.p);
    gl.uniformMatrix4fv(pass.u.vp,false,matrix);
    gl.uniform4fv(pass.u.pose,pose);
    gl.uniform4fv(pass.u.aim,aim);
    gl.uniform4fv(pass.u.lean,lean);
    gl.uniform4fv(pass.u.action,action);
    gl.bindVertexArray(models.vao);
    let first=0;
    for(let model=0;model<instances.length;model++){
      const size=instances[model];
      if(!size)continue;
      const part=models.parts[model];
      gl.uniform1i(pass.u.first,first);
      gl.drawElementsInstanced(gl.TRIANGLES,part.count,models.indexType,part.offset,size);
      first+=size;
    }
  }

  function prepare(s,view) {
    const {time,vp,reduced}=view;
    const follow=1-Math.exp(-12*max(0,time-lastTime));
    lastTime=time;
    count=0;bossInstance=-1;pulse=0;
    instances.fill(0);wounds.fill(0);
    const preview=view.index<0;
    const human=s[self], bossId=!preview && s[1352]?apexId:-1;
    // Conservative clip bounds include the extended muzzle and cast shadow.
    const horizontal=hypot(1,view.focal/view.aspect);
    for (const id of order) {
      const blood=id<squadSize, boss=id===bossId, controlled=!preview && id===human;
      if (blood && id!==0 && s[40]===1) continue;
      const i=start(id);
      let x=s[i], y=boss?2.3:1.55, z=s[i+1], dx=s[i+2], dz=s[i+3];
      y-=.62*s[low+id];
      if (preview) {
        const spot=s[0]?germLineup[id-squadSize]:bloodLineup[id];
        if (!spot) continue;
        [x,z,y]=spot;
        if (blood) {
          dx=.8;dz=.6;
        } else {
          const distance=hypot(view.x-x,view.z-z);
          dx=(view.x-x)/distance;dz=(view.z-z)/distance;
        }
      }
      const alive=s[i+4]>0;
      if (!preview && !alive && view.fx.burst[id]) continue;
      if (alive) fallAt[id]=-1;
      else if (fallAt[id]<0) fallAt[id]=time;
      if (!preview && view.first && blood===(view.index<squadSize) &&
          (x-view.x)**2+(z-view.z)**2<1.65**2) continue;
      const w=vp[3]*x+vp[7]*y+vp[11]*z+vp[15];
      const screenX=vp[0]*x+vp[4]*y+vp[8]*z+vp[12];
      const radius=boss?5:3.6;
      if (w< -radius || Math.abs(screenX)>w+radius*horizontal) continue;

      if(boss)bossInstance=count;
      const k=count++*4;
      instances[boss?bossModel:kindOf(id)]++;
      const t=alive?0:min(1,(time-fallAt[id])/(reduced?.15:.53));
      const fall=t*t*(3-2*t);
      const phase=(reduced?0:time)+id*1.872;
      const sway=alive && !reduced?sin(phase*3.1):0;
      const shot=alive && !(controlled && s[1347]===5)?s[i+7]/.105:0;
      // Spawn protection flickers so a wasted shot explains itself.
      const hurt=alive && s[guard+id]>0?.45+.4*sin(s[guard+id]*22):s[i+8]/.28;
      const glide=alive && !reduced?.026:0;
      bank[2*id]+=((dx*s[i+9]+dz*s[i+10])*glide-bank[2*id])*follow;
      bank[2*id+1]+=((dx*s[i+10]-dz*s[i+9])*glide-bank[2*id+1])*follow;
      const jx=preview?0:view.fx.jolt[2*id], jz=preview?0:view.fx.jolt[2*id+1];
      const tilt=.092+bank[2*id]+jx*dx+jz*dz-.07*shot-.32*fall;
      const roll=bank[2*id+1]+dx*jz-dz*jx+.036*sway+fall*.57;
      if(!preview)for(let j=0;j<16;j++)wounds[4*k+j]=view.fx.wounds[16*id+j];
      const reload=s[i+6]>0?sin(PI*s[i+6]/(controlled?s[1349]:1.65)):0;
      const pitch=s[i+12]*(1-fall)+.033*shot-.41*reload;
      pose[k]=x; pose[k+1]=y+.036*sway+((boss?.3:.168)-y)*fall;
      pose[k+2]=z; pose[k+3]=fall;
      aim[k]=-dx; aim[k+1]=dz; aim[k+2]=-sin(pitch); aim[k+3]=cos(pitch);
      lean[k]=sin(tilt); lean[k+1]=cos(tilt); lean[k+2]=sin(roll); lean[k+3]=cos(roll);
      action[k]=hurt; action[k+1]=shot; action[k+2]=phase; action[k+3]=sway;
    }
    const site=sites[s[6]-1];
    if (site) {
      instances[chargeModel]=1;
      const k=count++*4;
      pose[k]=site.x; pose[k+1]=0; pose[k+2]=site.z; pose[k+3]=-1;
      const beat=.5+.5*cos(tau*s[3]*(s[3]<=5?3:1));
      pulse=reduced?.79+.21*beat:.21+1.5*beat**4;
      action[k]=0; action[k+1]=0; action[k+3]=pulse;
    }
    if(s[shown]>0 && s[1]<2){
      for(let id=players;id<players+2;id++){
        const i=start(id);
        // A hunter rounding a tight corner must not engulf the near plane.
        if((s[i]-view.x)**2+(s[i+1]-view.z)**2<1.44)continue;
        instances[hunterModel+s[shown]-1]++;
        const k=count++*4,t=reduced?0:time*6+id*PI;
        const dir=Math.atan2(s[i+9],s[i+10]);
        pose[k]=s[i];pose[k+1]=1.06+(id-players)*.85+.11*sin(t);pose[k+2]=s[i+1];pose[k+3]=0;
        aim[k]=-sin(dir);aim[k+1]=cos(dir);aim[k+2]=0;aim[k+3]=1;
        lean[k]=0;lean[k+1]=1;lean[k+2]=sin(t);lean[k+3]=cos(t);
        action[k]=0;action[k+1]=s[i+7]/.18;action[k+2]=t;action[k+3]=sin(t);
      }
    }
    if(!preview && s[shown+1]>0){
      const x=s[1355],z=s[1356],target=s[1357];
      if(!view.first || (x-view.x)**2+(z-view.z)**2>1.25**2){
        const k=count++*4;
        instances[turretModel]=1;
        let yaw=s[0]?0:PI, pitch=0;
        if(target>=0){
          const i=start(target),dx=s[i]-x,dz=s[i+1]-z;
          yaw=Math.atan2(dx,dz);
          pitch=Math.atan2((target===bossId?2.3:1.55)-turretHeight,hypot(dx,dz));
        }else if(!reduced)yaw+=.82*sin(time*1.6);
        pose[k]=x;pose[k+1]=turretHeight;pose[k+2]=z;pose[k+3]=0;
        aim[k]=-sin(yaw);aim[k+1]=cos(yaw);aim[k+2]=-sin(pitch);aim[k+3]=cos(pitch);
        lean[k]=0;lean[k+1]=1;lean[k+2]=0;lean[k+3]=1;
        action[k]=0;action[k+1]=s[1358]/.14;action[k+2]=0;action[k+3]=0;
      }
    }
    illuminate(view);
  }

  // The caller owns the framebuffer, viewport and depth state.
  function cast(view) {
    if (count) render(depth,view.shadow.vp);
  }

  function draw(s,view) {
    if (!count) return;
    const {vp}=view, {vp:lightVp,on}=view.shadow;
    gl.useProgram(shadow.p);
    gl.uniformMatrix4fv(shadow.u.vp,false,vp);
    gl.uniform1i(shadow.u.bossInstance,bossInstance);
    gl.uniform4fv(shadow.u.pose,pose);
    gl.uniform1f(shadow.u.lamp,pulse*gain);
    gl.uniform1f(shadow.u.strength,on?.5:1);
    gl.bindVertexArray(null);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
    gl.blendFunc(gl.ONE,gl.ONE);
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    gl.useProgram(p);
    gl.uniform3f(u.eye,view.x,view.y,view.z);
    gl.uniform1i(u.quality,view.quality);
    gl.uniformMatrix4fv(u.lightVp,false,lightVp);
    gl.uniform2f(u.shadowing,on?1:0,.5*hypot(lightVp[2],lightVp[6],lightVp[10]));
    gl.uniform4fv(u.warm,warm);
    gl.uniform4fv(u.cool,cool);
    gl.uniform4fv(u.wounds,wounds);
    gl.uniform4fv(u.flash,view.index<0?dark:view.fx.light);
    gl.uniform3fv(u.flashTint,view.fx.tint);
    render(colour,vp);
  }

  return {prepare,cast,draw};
}
