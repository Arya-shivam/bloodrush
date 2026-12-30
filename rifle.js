import {program} from './gl.js';
import {start,self} from './arena.js';
import {roomLight} from './world.js';

// Model space: receiver at the origin, bore along +Z, optic on the Y axis.
const weapons=[
  {build:bioRifle, muzzle:2.56, sight:.444, kick:1, glow:[1,.21,.024]},
  {build:smg, muzzle:1.49, sight:.389, kick:.54, glow:[.59,.13,1]},
  {build:shotgun, muzzle:2.24, sight:.416, kick:1.6, glow:[1,.095,.015]},
  {build:sniper, muzzle:3.52, sight:.562, kick:1.32, glow:[.1,.69,1]},
  {build:launcher, muzzle:1.95, sight:.533, kick:1.17, glow:[.42,1,.033]},
  {build:blade, muzzle:2.13, sight:0, kick:0, glow:[.06,.85,1]},
  {build:minigun, muzzle:2.64, sight:.536, kick:.64, glow:[1,.38,.026]}
];

// Linear base colour and metalness. -1 denotes a lamp, -2 a glass fluid vessel.
const steel = [.235,.24,.245,.94], titanium = [.37,.355,.33,.95];
const blue = [.082,.095,.125,.92], graphite = [.036,.038,.042,.55];
const rubber = [.017,.0165,.016,0], recess = [.004,.004,.0045,0];
const enamel = [.088,.09,.071,.3], copper = [.4,.17,.08,.95];
const plasma = [.03,.43,.6,-2], ice = [.09,.66,.86,-1], amber = [1.75,.5,.035,-1];
const crimson = [.15,.017,.014,.5], gold = [.43,.27,.095,.95];
const violet = [.36,.085,.74,-2], lime = [.21,.62,.03,-2];

function makeWeapon(gl,spec) {
  const vertices = [], indices = [];
  let moving=65536;
  function movingParts() {moving=vertices.length/11;}

  // Loft a chamfered rectangle or a round profile. The narrow end bevels and
  // chamfer planes expose bare metal where the coating has rubbed through.
  function solid(mat,x,y,z0,z1,w,h,corner,bevel,rake=0,sides=0,taper=0) {
    function profile(inset) {
      const a=w-inset, b=h-inset;
      if(sides) {
        const ring=[];
        for(let i=0;i<sides;i++) {
          const t=i*2*Math.PI/sides;
          ring.push([a*Math.cos(t),b*Math.sin(t)]);
        }
        return ring;
      }
      if(!corner)return [[-a,-b],[a,-b],[a,b],[-a,b]];
      const cut=Math.min(corner,a*.85,b*.85);
      return [[-a+cut,-b],[a-cut,-b],[a,-b+cut],[a,b-cut],
              [a-cut,b],[-a+cut,b],[-a,b-cut],[-a,-b+cut]];
    }
    function vertex(p,z,nx,ny,nz,edge) {
      ny-=nz*rake;
      let px=x+p[0], py=y+p[1];
      if(taper) {
        // Draw both facets of the blade to the same upswept point.
        const slope=taper/(z1-z0), t=slope*(z-z0);
        nz+=slope*(nx*px+ny*(py-.16));
        px*=1-t;
        py+=(.16-py)*t;
      }
      const k=1/Math.hypot(nx,ny,nz);
      vertices.push(px,py,z+rake*p[1],nx*k,ny*k,nz*k,...mat,edge);
    }
    const outer=profile(0), end=bevel?profile(bevel):outer, count=outer.length;
    function band(r0,r1,za,zb,nz) {
      for(let i=0;i<count;i++) {
        const j=(i+1)%count, a=outer[i], b=outer[j];
        const k=1/Math.hypot(b[1]-a[1],a[0]-b[0]);
        const nx=(b[1]-a[1])*k, ny=(a[0]-b[0])*k;
        const wear=nz?1:corner&&i%2?.48:0;
        const base=vertices.length/11;
        const ax=sides?a[0]/w:nx, ay=sides?a[1]/h:ny;
        const bx=sides?b[0]/w:nx, by=sides?b[1]/h:ny;
        vertex(r0[i],za,ax,ay,nz,wear);
        vertex(r0[j],za,bx,by,nz,wear);
        vertex(r1[j],zb,bx,by,nz,wear);
        vertex(r1[i],zb,ax,ay,nz,wear);
        indices.push(base,base+1,base+2,base,base+2,base+3);
      }
    }
    if(bevel)band(end,outer,z0,z0+bevel,-1);
    band(outer,outer,z0+bevel,z1-bevel,0);
    if(bevel)band(outer,end,z1-bevel,z1,1);
    for(const sign of [-1,1]) {
      const base=vertices.length/11;
      for(let i=0;i<count;i++)vertex(end[i],sign<0?z0:z1,0,0,sign,0);
      for(let i=2;i<count;i++)indices.push(base,base+i-1,base+i);
    }
  }
  // Full width and height for prismatic parts; radius for turned parts.
  function box(mat,x,y,z0,z1,w,h,corner=0,bevel=0,rake=0,taper=0) {
    solid(mat,x,y,z0,z1,w/2,h/2,corner,bevel,rake,0,taper);
  }
  function tube(mat,z0,z1,r,bevel=0,x=0,y=0,sides=20) {
    solid(mat,x,y,z0,z1,r,r,0,bevel,0,sides);
  }

  // A tangential part around the bore or optic, including its bevel normals.
  function radial(mat,angle,radius,y,z0,z1,w,h,bevel=0) {
    const base=vertices.length,c=Math.cos(angle),s=Math.sin(angle);
    box(mat,0,radius,z0,z1,w,h,0,bevel);
    for(let j=base;j<vertices.length;j+=11) {
      const x=vertices[j],v=vertices[j+1],nx=vertices[j+3],ny=vertices[j+4];
      vertices[j]=x*c-v*s;vertices[j+1]=y+x*s+v*c;
      vertices[j+3]=nx*c-ny*s;vertices[j+4]=nx*s+ny*c;
    }
  }

  // A slotted screw head seated on the left or right flank of a housing.
  function bolt(mat,side,x,y,z,r=.019) {
    const base=vertices.length;
    tube(mat,-.004,.012,r,.004,0,0,8);
    box(recess,0,0,.0115,.0125,r*1.35,r*.3);
    for(let j=base;j<vertices.length;j+=11) {
      const across=vertices[j],nx=vertices[j+3];
      vertices[j]=x+side*vertices[j+2];vertices[j+1]+=y;vertices[j+2]=z-side*across;
      vertices[j+3]=side*vertices[j+5];vertices[j+5]=-side*nx;
    }
  }
  // Cross-slotted accessory rail.
  function rail(y,z0,count,w) {
    for(let j=0;j<count;j++)box(steel,0,y,z0+j*.074,z0+j*.074+.046,w,.03,.01);
  }

  spec.build({box,tube,radial,bolt,rail,movingParts},spec);
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
  for(const [slot,size,offset] of [[0,3,0],[1,3,3],[2,4,6],[3,1,10]]) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot,size,gl.FLOAT,false,44,offset*4);
  }
  return {vao,count:indices.length,moving};
}

function bioRifle({box,tube,bolt},{muzzle:muzzleZ}) {
  for(const z of [-.2,.2,.62])bolt(steel,-1,-.279,-.115,z,.016);
  for(const y of [-.11,.075])bolt(steel,-1,-.195,y,-.665);
  // Recoil pad, receiver, raised shoulder plates and charging rail.
  box(rubber,0,-.042,-.92,-.75,.43,.49,.067,.024);
  box(blue,0,-.024,-.78,-.36,.39,.45,.063,.028);
  box(graphite,0,0,-.42,.85,.424,.442,.058,.025);
  box(steel,0,.018,-.47,-.34,.445,.447,.062,.014);
  box(blue,0,.202,-.36,.75,.356,.094,.033,.014);
  box(recess,0,.25,-.64,.72,.212,.028,.01);
  for(let i=0;i<7;i++)box(steel,0,.271,-.614+i*.078,-.563+i*.078,.241,.048,.018,.006);
  box(recess,0,-.028,-.929,-.918,.282,.32,.047);
  for(let i=0;i<3;i++)box(ice,0,.043-i*.063,-.933,-.928,.155-i*.027,.021);

  // Angled pistol grip and the shorter, ribbed forward grip.
  box(rubber,0,-.373,-.245,.038,.222,.55,.037,.018,.32);
  box(blue,0,-.655,-.341,-.039,.25,.081,.02,.016);
  box(steel,0,-.213,.72,1.34,.275,.145,.037,.011);
  box(rubber,0,-.452,.838,1.124,.196,.41,.033,.018,.22);
  for(let i=0;i<5;i++) {
    const z=.876-i*.014;
    box(graphite,0,-.334-i*.064,z,z+.265,.214,.034,.012,.006,.22);
  }
  box(blue,0,-.665,.761,1.103,.224,.084,.024,.017);

  // A luminous pressure ampoule set into a dark cradle. Machined collars,
  // retaining straps and gauge ticks stand proud of the cylinder.
  box(recess,-.211,.037,-.32,.78,.13,.303,.035,.014);
  tube(plasma,-.226,.665,.099,0,-.248,.043);
  for(const z of [-.316,.642]) {
    tube(steel,z,z+.116,.134,.012,-.248,.043,12);
    tube(graphite,z+.023,z+.054,.14,.006,-.248,.043,12);
    tube(copper,z+.068,z+.087,.136,0,-.248,.043,12);
  }
  for(const z of [.003,.418])tube(blue,z,z+.046,.112,.007,-.248,.043,12);
  for(let i=0;i<6;i++)box(blue,-.346,.048,.078+i*.055,.09+i*.055,.008,i%3?.043:.085);
  box(steel,-.23,-.115,-.283,.722,.098,.049,.015,.008);
  box(blue,.217,.024,-.298,.702,.072,.283,.026,.016);
  box(ice,.23,.17,-.229,.531,.023,.008);

  // Open louvres expose a dark inner heat sink between the two shroud rails.
  tube(recess,.79,1.69,.159,.014);
  box(enamel,0,.012,.746,.875,.425,.423,.061,.016);
  box(enamel,0,.156,.846,1.61,.315,.096,.026,.015);
  box(blue,0,-.139,.835,1.633,.318,.103,.028,.014);
  box(graphite,0,.201,.843,1.56,.136,.028,.012);
  for(let i=0;i<6;i++) {
    const z=.881+i*.114;
    box(steel,0,.221,z,z+.072,.165,.031,.01,.006);
    for(const sign of [-1,1])box(blue,sign*.152,.01,z,z+.061,.054,.253,.012,.007,-.27);
  }
  box(steel,0,.01,1.559,1.685,.362,.389,.057,.017);
  tube(graphite,1.662,1.812,.163,.014);
  tube(copper,1.724,1.762,.169,.006);
  tube(titanium,1.793,2.297,.109,.009);
  for(let i=0;i<4;i++)tube(blue,1.819+i*.055,1.85+i*.055,.131,.005);
  tube(steel,2.229,2.35,.147,.013);
  tube(graphite,2.331,2.51,.136,.007);
  tube(ice,2.352,2.373,.14);
  tube(titanium,2.494,muzzleZ,.151,.01);
  tube(recess,muzzleZ-.005,muzzleZ+.001,.097);

  // Reflex sight: an open hood, two alignment lamps and a suspended amber pip.
  box(graphite,0,.272,-.104,.339,.354,.091,.028,.012);
  box(titanium,0,.308,-.088,.235,.326,.054,.017,.008);
  for(const sign of [-1,1]) {
    box(blue,sign*.146,.434,-.049,.087,.056,.251,.018,.009);
    box(ice,sign*.146,.383,-.053,-.048,.018,.076);
    tube(steel,-.114,-.103,.022,0,sign*.119,.272,8);
    tube(recess,-.115,-.113,.011,0,sign*.119,.272,6);
    box(amber,sign*.049,.444,-.024,-.017,.039,.007);
  }
  box(blue,0,.546,-.051,.089,.345,.063,.02,.011);
  tube(amber,-.025,-.016,.011,0,0,.444,10);
  box(amber,0,.4,-.024,-.017,.007,.032);
}

// The shorter guns mount different open sights on the same dovetail.
function sight(box,tube,y,light,hood=true) {
  box(steel,0,y-.139,-.084,.247,.34,.068,.018,.007);
  for(const sign of [-1,1]) {
    box(graphite,sign*.14,y,-.058,.073,.048,.24,.014,.007);
    box(light,sign*.14,y-.028,-.061,-.056,.017,.062);
    box(light,sign*.059,y,-.04,-.033,.042,.006);
  }
  if(hood)box(graphite,0,y+.119,-.058,.073,.328,.041,.015,.006);
  tube(amber,-.04,-.033,.009,0,0,y,10);
}

function grip(box) {
  box(rubber,0,-.394,-.281,.028,.236,.546,.04,.022,.34);
  box(steel,0,-.655,-.37,-.042,.256,.075,.026,.013);
  for(let j=0;j<4;j++)
    box(graphite,0,-.321-j*.079,-.25-j*.027,.065-j*.027,.247,.04,.013,.005,.34);
}

function smg({box,tube,bolt,rail},{muzzle,sight:y}) {
  grip(box);
  rail(.237,.29,6,.19);
  bolt(steel,-1,-.1965,-.1,-.598);
  for(const z of [-.33,.57])bolt(steel,-1,-.2575,-.082,z,.017);
  box(graphite,0,0,-.61,.68,.366,.369,.067,.022);
  box(steel,0,.192,-.45,.44,.248,.067,.024,.008);
  box(blue,0,-.018,-.665,-.53,.393,.418,.07,.018);
  box(recess,0,0,-.672,-.66,.294,.25,.046);
  for(let j=-1;j<=1;j++)box(violet,j*.061,0,-.678,-.67,.026,.158-Math.abs(j)*.052);
  // Paired capacitor banks sandwich a compact ceramic action.
  for(const sign of [-1,1]) {
    const x=sign*.184;
    tube(violet,-.393,.647,.078,0,x,.094);
    for(let j=0;j<5;j++)tube(steel,-.425+j*.247,-.369+j*.247,.092,.008,x,.094,12);
    box(enamel,x,-.081,-.42,.68,.147,.143,.03,.013,-.39);
    for(let j=0;j<6;j++)box(recess,sign*.258,-.074,-.218+j*.103,-.168+j*.103,.008,.098,0,0,-.39);
  }
  box(graphite,0,-.37,.302,.543,.215,.573,.036,.016,-.24);
  box(enamel,0,-.63,.337,.648,.261,.089,.025,.01);
  box(enamel,0,.012,.585,.751,.493,.406,.072,.02);
  tube(violet,.746,1.25,.129);
  for(let j=0;j<5;j++)tube(blue,.752+j*.098,.81+j*.098,.178,.011,0,0,10);
  tube(titanium,1.21,1.38,.151,.012);
  tube(violet,1.377,1.418,.15);
  tube(graphite,1.401,muzzle,.171,.012);
  sight(box,tube,y,violet,false);
}

function shotgun({box,tube,bolt,rail,movingParts},{muzzle,sight:y}) {
  grip(box);
  rail(.294,.31,7,.22);
  for(const y of [-.12,.1])bolt(steel,-1,-.2695,y,-.59,.022);
  bolt(steel,-1,-.2695,-.11,.725,.022);
  box(rubber,0,-.053,-.919,-.674,.393,.462,.045,.019);
  box(crimson,0,-.013,-.718,.776,.539,.481,.075,.029);
  box(steel,0,0,-.444,-.273,.561,.478,.065,.014);
  box(graphite,0,.232,-.569,.889,.341,.103,.035,.018);
  // Four red cartridges in a sprung carrier, brass rims facing the shooter.
  box(graphite,-.276,-.031,-.194,.679,.081,.354,.02,.008);
  for(let j=0;j<4;j++){
    const z=-.201+j*.212;
    tube(crimson,z,z+.191,.079,0,-.355,.015,12);
    tube(gold,z,z+.053,.086,.007,-.355,.015,12);
    tube(recess,z-.002,z,.038,0,-.355,.015,12);
    box(steel,-.363,-.087,z+.089,z+.151,.124,.091,.02,.007);
  }
  for(const sign of [-1,1]){
    const x=sign*.147;
    tube(blue,.676,muzzle,.146,.012,x,.046);
    tube(steel,.749,.89,.158,.015,x,.046);
    tube(crimson,1.785,1.942,.157,.011,x,.046);
    tube(titanium,2.082,2.193,.154,.008,x,.046);
    tube(amber,2.047,2.065,.149,0,x,.046);
  }
  box(steel,0,.178,.78,2.12,.088,.062,.014,.008);
  box(amber,0,.224,2.039,2.079,.032,.057);
  tube(graphite,.633,2.06,.093,.012,0,-.159);
  sight(box,tube,y,amber,false);
  movingParts();
  box(crimson,0,-.222,.971,1.695,.497,.229,.053,.018);
  for(let j=0;j<7;j++)box(rubber,0,-.242,1.007+j*.094,1.057+j*.094,.522,.23,.053,.009);
}

function sniper({box,tube,radial,bolt},{muzzle,sight:y}) {
  grip(box);
  for(const z of [-.87,-.64])bolt(steel,-1,-.166,-.12,z);
  box(blue,0,-.036,-.957,-.178,.332,.386,.054,.021);
  box(enamel,0,.025,-.549,1.474,.392,.404,.055,.025);
  box(graphite,0,.24,-.446,1.266,.269,.076,.025,.009);
  tube(plasma,-.434,1.395,.062,0,-.198,.066);
  for(const z of [-.452,.125,.514,1.271])tube(gold,z,z+.079,.083,.008,-.198,.066,12);
  box(steel,-.213,-.093,-.399,1.361,.062,.042,.012,.006);
  tube(blue,1.397,3.09,.104,.009);
  for(let j=0;j<8;j++)tube(steel,1.46+j*.072,1.49+j*.072,.137,.005);
  tube(gold,2.04,2.14,.119,.006);
  tube(enamel,2.968,muzzle,.139,.014);
  for(let j=0;j<3;j++)tube(blue,3.044+j*.147,3.122+j*.147,.144,.007);
  // Hollow telescopic sight. Only the housing occludes the zoomed scene.
  for(const z of [-.176,.769])box(graphite,0,.316,z,z+.188,.22,.167,.025,.009);
  for(let j=0;j<24;j++){
    const a=j*Math.PI/12;
    radial(graphite,a,.237,y,-.353,1.072,.073,.065);
    radial(steel,a,.255,y,-.369,-.299,.075,.081,.005);
    radial(gold,a,.255,y,.941,.977,.075,.079);
    if(j%2===0)radial(ice,a,.194,y,-.356,-.35,.009,j%6?.02:.039);
  }
  box(blue,0,y+.289,.101,.288,.153,.127,.024,.009);
  box(gold,0,y+.351,.101,.288,.149,.026,.012,.005);
  for(let j=0;j<4;j++)radial(ice,j*Math.PI/2,.081,y,.368,.374,.004,.112);
  tube(amber,.368,.375,.006,0,0,y,10);
}

function launcher({box,tube,radial},{muzzle,sight:y}) {
  grip(box);
  tube(graphite,-.731,.386,.32,.03);
  tube(steel,-.755,-.651,.339,.018);
  tube(recess,-.762,-.751,.253);
  tube(lime,-.77,-.76,.159);
  tube(blue,-.774,-.768,.118);
  // A caged pressure vessel with a graduated fluid window.
  tube(lime,-.461,1.34,.336);
  for(const z of [-.535,.187,1.204]){
    tube(blue,z,z+.172,.39,.017,0,0,16);
    tube(gold,z+.047,z+.087,.397,.005,0,0,16);
  }
  for(let j=0;j<8;j++)radial(steel,j*Math.PI/4,.337,0,-.433,1.327,.078,.061,.011);
  for(let j=0;j<7;j++)box(blue,-.331,.073,.416+j*.104,.437+j*.104,.022,j%3?.066:.124);
  tube(steel,1.317,1.866,.262,.019);
  tube(graphite,1.455,1.72,.303,.02);
  tube(lime,1.699,1.799,.291);
  tube(blue,1.786,muzzle,.324,.017);
  box(blue,0,.346,-.194,.373,.207,.083,.026,.012);
  sight(box,tube,y,lime);
}

function blade({box,tube},{muzzle}) {
  tube(rubber,-.62,.24,.112,.019);
  for(let j=0;j<8;j++)tube(blue,-.562+j*.096,-.502+j*.096,.126,.01,0,0,10);
  tube(titanium,-.681,-.597,.146,.015);
  tube(ice,.142,.216,.128);
  box(blue,0,0,.203,.337,.314,.639,.066,.018,.23);
  box(titanium,0,0,.311,.385,.221,.586,.057,.017,.23);
  tube(graphite,.136,.276,.067,.007,0,.217,12);
  tube(plasma,.129,.149,.046,0,0,.217,12);
  // Laminated spine, luminous fuller and an exposed cutting edge.
  box(blue,0,.024,.289,muzzle,.109,.303,.052,.008,0,.996);
  box(titanium,0,.139,.31,muzzle,.071,.105,.034,0,0,.996);
  box(plasma,0,-.116,.27,muzzle,.081,.157,.037,0,0,.996);
  box(ice,0,-.189,.273,muzzle,.024,.037,.011,0,0,.996);
  for(const sign of [-1,1]){
    box(ice,sign*.054,.035,.289,muzzle,.009,.021,0,0,0,.996);
    for(let j=0;j<3;j++)box(titanium,sign*.053,.091,.423+j*.085,.461+j*.085,.013,.06,0,0,.42);
  }
}

function minigun({box,tube,radial,bolt,movingParts},{muzzle,sight:y}) {
  grip(box);
  for(const y of [-.19,.19]){
    bolt(steel,-1,-.34,y,-.655,.023);
    bolt(steel,-1,-.3545,y,-.505,.023);
  }
  box(graphite,0,-.014,-.742,.559,.68,.728,.107,.032);
  box(gold,0,.023,-.583,-.426,.709,.69,.091,.013);
  box(steel,0,.015,-.771,-.706,.541,.518,.077,.014);
  box(recess,0,.045,-.78,-.766,.418,.298,.032);
  for(let j=0;j<5;j++)box(amber,-.142+.071*j,.046,-.785,-.779,.034,.163);
  for(let j=0;j<6;j++){
    const z=-.369+j*.127;
    box(blue,-.341,.072,z,z+.086,.077,.472,.02,.008,-.27);
    box(gold,-.315,.265,z,z+.086,.114,.062,.015,.006,-.27);
  }
  tube(steel,.362,.645,.405,.024,0,0,16);
  tube(gold,.467,.557,.409,.009,0,0,16);
  box(blue,0,.351,-.256,.384,.302,.075,.022,.009);
  sight(box,tube,y,amber);
  movingParts();
  tube(recess,.59,2.436,.13,.011);
  for(let j=0;j<6;j++){
    const a=j*Math.PI/3,x=Math.cos(a)*.238,b=Math.sin(a)*.238;
    tube(blue,.602,muzzle,.102,.009,x,b,12);
    tube(steel,2.259,2.596,.115,.008,x,b,12);
    tube(amber,2.368,2.396,.116,0,x,b,12);
    radial(titanium,a,.348,0,1.953,2.183,.101,.057,.009);
  }
  for(const z of [.876,1.96]){
    tube(steel,z,z+.212,.351,.019,0,0,12);
    tube(gold,z+.051,z+.149,.36,.011,0,0,12);
  }
}

const vertex=`#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 coating;
layout(location=3) in float edge;
uniform mat3 basis;
uniform vec3 origin;
uniform vec4 lens; // focal x,y, vertical anchor, depth offset
uniform vec4 effects; // time, flash intensity, exposure gain, flare pass
uniform vec4 cartridge; // emission colour, bore length
uniform vec4 mechanism; // barrel rotation, pump travel, first moving vertex
uniform vec2 port;
out vec3 shape, local, pos, facing; // unspun and spun model space, view space
out float wear;
flat out vec4 material;
flat out vec2 turn;
void main(){
  bool flare=effects.w>0.;
  shape=local=point;
  facing=normal;
  turn=vec2(1.,0.);
  if(float(gl_VertexID)>=mechanism.w){
    turn=mechanism.xy;
    local.xy=mat2(turn,-turn.y,turn.x)*local.xy;
    local.z+=mechanism.z;
  }
  if(flare){
    local=vec3(float((gl_VertexID&1)*2-1),float((gl_VertexID&2)-1),0.);
    pos=origin+basis*vec3(port,cartridge.w);
    pos.xy+=local.xy*(.31+.36*effects.y);
  }else pos=origin+basis*local;
  wear=edge;
  material=coating;
  gl_Position=vec4(pos.xy*lens.xy+vec2(0.,pos.z*lens.z),pos.z*1.001-lens.w,pos.z);
}`;

const fragment=`#version 300 es
precision highp float;
in vec3 shape, local, pos, facing;
in float wear;
flat in vec4 material;
flat in vec2 turn;
uniform mat3 basis;
uniform vec4 effects, cartridge;
uniform vec3 spill;
uniform float seed;
uniform sampler2D cellMap, vesselMap;
// Lights in view space. Direction or position in xyz, power in w.
uniform vec3 key, flashTint;
uniform vec4 warm, cool, flash, fires[4];
out vec4 pixel;
float hash(vec3 p){
  p=fract(p*.1031);
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float noise(vec3 p){
  vec3 i=floor(p), f=p-i;
  f*=f*(3.-2.*f);
  vec2 o=vec2(0.,1.);
  vec4 a=mix(vec4(hash(i),hash(i+o.xyx),hash(i+o.xxy),hash(i+o.xyy)),
             vec4(hash(i+o.yxx),hash(i+o.yyx),hash(i+o.yxy),hash(i+o.yyy)),f.x);
  vec2 b=mix(a.xz,a.yw,f.y);
  return mix(b.x,b.y,f.z);
}
// Burning propellant: ragged petals, different for each round.
vec3 burst(vec2 p){
  float r=length(p);
  vec2 dir=p/max(r,.001);
  float petals=noise(vec3(dir*2.6,seed));
  float fray=noise(vec3(p*6.-dir*effects.x*9.,seed+4.7));
  fray=.65*fray+.35*noise(vec3(p*15.,seed-effects.x*7.));
  float reach=.2+1.15*petals*petals;
  float edge=r+(fray-.5)*.55;
  float flame=1.-smoothstep(reach*.3,reach,edge);
  float core=1.-smoothstep(.03,.28,r+(fray-.5)*.24);
  float glow=max(0.,1.-r);
  vec3 fringe=mix(vec3(1.,.34,.06),cartridge.rgb,.38);
  vec3 color=fringe*(flame*(.7+2.6*fray*fray)+.3*glow*glow);
  color+=vec3(2.6,1.35,.45)*flame*flame*fray+vec3(5.4,4.1,2.7)*core;
  return effects.y*color*(1.-smoothstep(.72,1.,r));
}
// Diffuse plus GGX for one unit light, clamped so tiny glints stay stable.
vec3 beam(vec3 N,vec3 V,vec3 L,vec3 diffuse,vec3 f0,float rough){
  float nl=dot(N,L);
  if(nl<=0.)return vec3(0.);
  vec3 H=normalize(V+L);
  float nh=max(0.,dot(N,H)), nv=max(.05,dot(N,V));
  float a=rough*rough, k=.5*a, d=nh*nh*(a*a-1.)+1.;
  float lobe=a*a/(d*d)*.25/((nl*(1.-k)+k)*(nv*(1.-k)+k));
  vec3 F=f0+(1.-f0)*pow(1.-clamp(dot(V,H),0.,1.),5.);
  return (diffuse+min(lobe*F,vec3(4.)))*nl;
}
vec3 bulb(vec4 light,vec3 N,vec3 V,vec3 diffuse,vec3 f0,float rough){
  if(light.w<=0.)return vec3(0.);
  vec3 l=light.xyz-pos;
  float d=dot(l,l);
  return beam(N,V,l/sqrt(d+.01),diffuse,f0,rough)*light.w/(1.+.55*d);
}
// Wet red cavern below, a dim warm opening above and one cold strip.
vec3 cavern(vec3 R,float rough){
  float up=clamp(.5+.5*R.y,0.,1.);
  vec3 light=vec3(.12,.013,.008)*(1.-up)*(1.-up);
  light+=vec3(.3,.205,.145)*(.35+min(1.4,warm.w))*pow(up,mix(5.,1.6,rough));
  float width=mix(.06,.5,rough);
  float strip=1.-smoothstep(0.,width,abs(R.y-.62+R.x*.22));
  light+=vec3(.4,.56,.7)*(.4+min(1.2,cool.w))*strip*mix(1.5,.3,rough);
  return light;
}
vec4 lookup(sampler2D map,mat2 fit,vec2 uv,vec2 dx,vec2 dy){
  return textureGrad(map,fit*uv,fit*dx,fit*dy);
}
vec3 shade(){
  vec3 V=normalize(-pos), n=normalize(facing);
  // Chart the dominant model plane: x runs across the bore, y along it.
  bool cap=abs(n.z)>.8, side=abs(n.x)>abs(n.y)*1.01;
  vec3 along=cap?vec3(0.,1.,0.):vec3(0.,0.,1.);
  vec3 across=cap?vec3(1.,0.,0.):side?vec3(0.,n.x<0.?-1.:1.,0.):vec3(n.y<0.?-1.:1.,0.,0.);
  vec3 sx=dFdx(shape), sy=dFdy(shape);
  vec2 uv=vec2(dot(across,shape),dot(along,shape));
  vec2 dx=vec2(dot(across,sx),dot(along,sx)), dy=vec2(dot(across,sy),dot(along,sy));
  mat2 spin=mat2(turn,-turn.y,turn.x);

  if(material.w<0.){
    vec3 N=normalize(basis*vec3(spin*n.xy,n.z));
    float nv=clamp(dot(N,V),0.,1.);
    if(material.w>-1.5)return material.rgb*(.62+.38*nv);
    // Murky fluid behind thick glass. The bore-wise view angle finds the
    // axis of the tube, so the filament stays thin from every direction.
    vec3 eye=V*basis;
    float axis=cap?.8:abs(dot(normalize(n.xy+.0001),normalize(eye.xy+.0001)));
    float murk=noise(vec3(shape.xy*9.,shape.z*6.-effects.x*.32));
    murk=.6*murk+.4*noise(vec3(shape.xy*23.,shape.z*17.-effects.x*.5));
    float core=smoothstep(.976,1.,axis);
    float wall=1.-smoothstep(.16,.42,axis);
    float film=lookup(cellMap,mat2(.7,.1,-.1,.7),uv,dx,dy).a;
    vec3 color=material.rgb*(.035+.34*axis*axis*murk*murk)*(1.-.75*wall);
    color+=material.rgb*core*(.55+1.5*murk);
    // Seen end-on, the eye looks down the whole lit column.
    if(cap)color+=material.rgb*(.35+.5*murk);
    color+=material.rgb*.16*smoothstep(.1,.2,axis)*wall;
    color*=.45+.68*film;
    float fresnel=.04+.96*pow(1.-nv,5.);
    float rough=.16+.4*(1.-film);
    color+=cavern(reflect(-V,N),rough)*fresnel;
    vec3 f0=vec3(.04);
    color+=beam(N,V,key,vec3(0.),f0,rough)*vec3(.75,.61,.52);
    color+=bulb(flash,N,V,vec3(.01),f0,rough)*flashTint;
    return color;
  }

  // Bore-wise machining, slanted scratches, pitted finish and handling marks.
  vec4 brush=lookup(vesselMap,mat2(3.7,0.,0.,.21),uv,dx,dy);
  vec4 scrape=lookup(vesselMap,mat2(1.5,-.07,.62,.16),uv,dx,dy);
  vec4 pits=lookup(cellMap,mat2(2.8,.5,-.5,2.8),uv,dx,dy);
  vec4 film=lookup(cellMap,mat2(.5,-.31,.31,.5),uv,dx,dy);
  float low=noise(shape*vec3(4.3,4.3,3.1)+7.);
  float mid=noise(shape*vec3(17.,17.,11.));
  float high=noise(shape*53.);
  float nick=brush.r-.5;

  float scratch=smoothstep(.15,.27,abs(scrape.r-.5))*smoothstep(.42,.64,mid+.4*(low-.5));
  float worn=wear*smoothstep(.36,.62,mid*.6+high*.4+nick*.9+.35*(low-.5));
  worn=max(worn,.7*scratch);
  float exposed=worn*smoothstep(.1,.3,material.w);
  float metal=mix(material.w,1.,exposed);
  vec3 base=mix(material.rgb,vec3(.47,.455,.43),exposed*.85)+(worn-exposed)*.03;
  base*=mix(.68,1.12,smoothstep(.55,.95,brush.a));
  float grime=smoothstep(.45,.76,low*.7+(1.-film.a)*.9)*(1.-worn);
  base=mix(base,base*.28+vec3(.006,.004,.003),grime*.8);
  float soot=(1.-smoothstep(0.,.6,cartridge.w-local.z))*(.35+.65*low);
  base*=1.-.6*soot;
  float rough=mix(.62,.35,metal)+(film.b-.388)*1.2+(mid-.5)*.18+abs(nick)*.4;
  rough+=.18*grime+.2*soot-.06*exposed;
  float blood=smoothstep(.645,.7,low*.6+high*.25+mid*.15);
  base=mix(base,vec3(.052,.0055,.0035)*(.6+.8*high),blood*.92);
  metal*=1.-blood;
  rough=clamp(mix(rough,.4,blood),.24,.92);

  vec2 slope=vec2(nick,(brush.g-.5)*.15)*.36+(pits.rg-.5)*mix(1.4,.7,metal);
  slope+=(scrape.rg-.5)*.35*scratch;
  vec3 m=n-across*slope.x-along*slope.y;
  vec3 N=normalize(basis*vec3(spin*m.xy,m.z));

  vec3 f0=mix(vec3(.04),base,metal), diffuse=base*(1.-metal);
  float open=(1.-.5*grime)*(.5+.5*smoothstep(-1.,.6,N.y));
  vec3 color=beam(N,V,key,diffuse,f0,rough)*vec3(.8,.65,.55);
  color+=beam(N,V,vec3(-.3,.45,-.841),diffuse,f0,rough)*vec3(.25,.23,.24);
  color*=open;
  if(warm.w>0.)color+=beam(N,V,warm.xyz,diffuse,f0,rough)*vec3(1.,.77,.63)*warm.w;
  if(cool.w>0.)color+=beam(N,V,cool.xyz,diffuse,f0,rough)*vec3(.32,1.1,1.64)*cool.w;
  color+=bulb(flash,N,V,diffuse,f0,rough)*flashTint;
  for(int i=0;i<4;i++)color+=bulb(fires[i],N,V,diffuse,f0,rough)*vec3(1.,.36,.08);

  // Split-sum reflection of the surroundings.
  float nv=clamp(dot(N,V),0.,1.);
  vec4 r=rough*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);
  float t=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;
  color+=cavern(reflect(-V,N),rough)*(f0*(r.z-1.04*t)+r.w+1.04*t)*open;
  color+=diffuse*mix(vec3(.05,.01,.008),vec3(.07,.055,.05),.5+.5*N.y)*open;

  // The vessel's own glow and the wrapped light of the round leaving the bore.
  vec3 vial=local-vec3(-.248,.043,clamp(local.z,-.19,.64));
  color+=spill*(base*.8+.015)*max(0.,1.-dot(vial,vial)*11.);
  float reach=cartridge.w-local.z;
  vec3 blast=mix(vec3(1.,.4,.1),cartridge.rgb,.4);
  color+=blast*(base+.02)*effects.y*(4.5+3.5*n.z)/(1.+5.*reach*reach);
  return color;
}
void main(){
  vec3 color=effects.w>0.?burst(local.xy):shade();
  pixel=vec4(color*effects.z,0.);
}`;

export function createRifle(gl) {
  const {p,u}=program(gl,vertex,fragment);
  const previous=gl.getParameter(gl.ARRAY_BUFFER_BINDING);
  const models=weapons.map(spec=>makeWeapon(gl,spec));
  gl.bindBuffer(gl.ARRAY_BUFFER,previous);
  const hdr=gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const gain=hdr?1:.32;
  const basis=new Float32Array(9);
  const room=new Float32Array(8),flash=new Float32Array(4),fires=new Float32Array(16);
  gl.useProgram(p);
  gl.uniform1i(u.cellMap,0);
  gl.uniform1i(u.vesselMap,1);
  const dot=(a,x,y,z)=>a[0]*x+a[1]*y+a[2]*z;
  // World position and power to view space.
  function place(view,from,to,j){
    const x=from[j]-view.x,y=from[j+1]-view.y,z=from[j+2]-view.z;
    to[j]=dot(view.right,x,y,z);to[j+1]=dot(view.up,x,y,z);to[j+2]=dot(view.ahead,x,y,z);
    to[j+3]=from[j+3];
  }
  function lights(view){
    const {right,up,ahead,fx}=view;
    // Normalised world direction of the key light that casts the shadows.
    const kx=-.3952,ky=.8694,kz=-.2964;
    gl.uniform3f(u.key,dot(right,kx,ky,kz),dot(up,kx,ky,kz),dot(ahead,kx,ky,kz));
    roomLight(view.x,view.z,room);
    for(let j=0;j<8;j+=4){
      const x=room[j],y=room[j+1],z=room[j+2],power=room[j+3];
      gl.uniform4f(j?u.cool:u.warm,dot(right,x,y,z),dot(up,x,y,z),dot(ahead,x,y,z),
        .6*power/(1+.2*power));
    }
    place(view,fx.light,flash,0);
    gl.uniform4fv(u.flash,flash);
    gl.uniform3fv(u.flashTint,fx.tint);
    for(let j=0;j<16;j+=4)place(view,view.fires,fires,j);
    gl.uniform4fv(u.fires,fires);
  }
  let fired=-1,spin=0,lastFrame=0,shots=0,push=0,twist=0,cant=0;
  return function draw(s,view) {
    const {index,time,aspect,reduced}=view,i=start(index);
    const human=index===s[self],id=human?s[1347]:0,spec=weapons[id],model=models[id];
    const ads=id===5?0:view.ads,hip=1-ads;
    const shot=s[i+7]/.105;
    // Let the mechanical cycle finish after the short simulation flash.
    if(human && shot>0)fired=s[10]+s[i+7]-.105;
    const elapsed=human && s[i+20] && s[10]>=fired?s[10]-fired:1;
    // Each round shoves the weapon further than the last one has settled.
    const dt=Math.min(.05,Math.max(0,time-lastFrame));
    push*=Math.exp(-15*dt);twist*=Math.exp(-11*dt);cant*=Math.exp(-10*dt);
    if(s[i+20]!==shots){
      if(s[i+20]>shots && shot>0){
        push=Math.min(1.75,push+spec.kick);
        twist+=(Math.random()-.5)*.09*spec.kick;cant+=(Math.random()-.5)*.13*spec.kick;
      }
      shots=s[i+20];
    }
    const kick=push*(reduced?.12:1.16-.76*ads);
    const flame=Math.max(0,shot*2.15-1.15)*(reduced?.23:1-.41*ads);
    const lateral=reduced?0:s[i+9]*s[i+3]-s[i+10]*s[i+2];
    const fraction=s[i+6] ? s[i+6]/(human?s[1349]:1.65) : 0;
    const reload=Math.sin(Math.PI*fraction)*(reduced?.16:1);
    const rack=reduced?0:Math.max(0,1-Math.abs(fraction-.19)*15);
    const bob=reduced?0:Math.sin(time*10)*Math.hypot(s[i+9],s[i+10])*.004;
    const fit=Math.min(1,aspect/.78);
    const offset=Math.max(.58,Math.min(1.28,aspect*.58));
    let roll=-lateral*.012*hip+reload*.94+(reduced?0:cant*(.35+.65*hip));
    let x=(offset-lateral*.005)*hip;
    // In ADS recoil travels along the bore so the optic stays on the ray.
    let y=(-.85+bob+kick*.037)*hip-spec.sight*ads-reload*.38+rack*.063;
    let z=1.44-kick*.2+ads*.12-rack*.15;
    let dx=-x/7.4+(reduced?0:twist*hip),dy=(-y/7.4+.1*kick)*hip;
    if(id===5) {
      // Fast diagonal cut through the centre, then a slower return to guard.
      const t=elapsed<.112?elapsed/.112:Math.max(0,1-(elapsed-.112)/.214);
      const cut=t*t*(3-2*t)*(reduced?.11:1);
      x=.85*offset-.98*cut;
      y=-.73+bob+.44*cut+.16*Math.sin(cut*Math.PI);
      z=1.23+.22*cut;
      dx=-.19-1.75*cut;
      dy=1.21-1.55*cut;
      roll+=.78-1.68*cut;
    }
    const c=Math.cos(roll),b=Math.sin(roll);
    const f=1/Math.hypot(dx,dy,1), fx=dx*f, fy=dy*f;
    const tilt=-c*dx-b*dy, r=1/Math.hypot(1,tilt);
    const rx=c*r, ry=b*r, rz=tilt*r;
    basis[0]=rx; basis[1]=ry; basis[2]=rz;
    basis[3]=fy*rz-f*ry; basis[4]=f*rx-fx*rz; basis[5]=fx*ry-fy*rx;
    basis[6]=fx; basis[7]=fy; basis[8]=f;

    let pump=0;
    if(id===2 && !reduced && elapsed>.19 && elapsed<.43)
      pump=-.24*Math.sin((elapsed-.19)*Math.PI/.24)**2;
    if(id===6 && !reduced && elapsed<.33) {
      const drive=Math.min(1,(.33-elapsed)/.23);
      spin=(spin+Math.min(.05,time-lastFrame)*13*drive*drive)%(2*Math.PI);
    }
    lastFrame=time;
    const rotorX=id===6?Math.cos(spin):1,rotorY=id===6?Math.sin(spin):0;
    const [red,green,blue]=spec.glow;
    gl.useProgram(p);
    gl.bindVertexArray(model.vao);
    lights(view);
    gl.uniform1f(u.seed,(s[i+20]%61)*2.37);
    gl.uniform3f(u.origin,x,y,z);
    gl.uniformMatrix3fv(u.basis,false,basis);
    gl.uniform4f(u.mechanism,rotorX,rotorY,pump,model.moving);
    gl.uniform4f(u.cartridge,red,green,blue,spec.muzzle);
    if(id===0)gl.uniform3f(u.spill,.01,.44,.6);
    else gl.uniform3f(u.spill,red*.3,green*.3,blue*.3);
    // Compress the view model into the near depth range without clearing it.
    const focal=(1.32+(id===3?.43*ads:0))*fit;
    gl.uniform4f(u.lens,focal/aspect,focal,-.94*(1-fit)*hip,1.08);
    gl.uniform4f(u.effects,reduced?0:time,flame,gain,0);
    gl.drawElements(gl.TRIANGLES,model.count,gl.UNSIGNED_SHORT,0);
    if(flame>0 && id!==5) {
      // The scene configures additive blending for plasma; reuse its factors.
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.uniform4f(u.effects,reduced?0:time,flame,gain,1);
      if(id===6)gl.uniform2f(u.port,rotorX*.238,rotorY*.238);
      else if(id===2)gl.uniform2f(u.port,s[i+20]%2?.147:-.147,.046);
      else gl.uniform2f(u.port,0,0);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  };
}
