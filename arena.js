// Grid rows run south to north, along world +Z. Use the same tiles for
// rendering, tactical maps, Blood collision, visibility and bot navigation.
const heart=[
  '###################',
  '#......GGGGG......#',
  '#..##.........##..#',
  '#...#..#...#..#...#',
  '#...#.........#...#',
  '#.#.............#.#',
  '#.#..#.#...#.#..#.#',
  '#....#.......#....#',
  '#..#...#...#...#..#',
  '#......#...#......#',
  '#..A.#.......#.P..#',
  '#....#...#...#....#',
  '#.#....#...#....#.#',
  '#.#.#..#...#..#.#.#',
  '#...#.........#...#',
  '#......BBBBB......#',
  '###################'
];
const lungs=[
  '###################',
  '#......GGGGG......#',
  '#..###.......###..#',
  '#..#...........#..#',
  '#..#...#.#.#...#..#',
  '#....#.#.#.#.#....#',
  '#.#..#.#...#.#..#.#',
  '#...##.......##...#',
  '#...#..#...#..#...#',
  '#......#...#......#',
  '#..A.#.##.##.#.P..#',
  '#....#.......#....#',
  '#.#..#.#...#.#..#.#',
  '#.#.##.#...#.##.#.#',
  '#...#.........#...#',
  '#......BBBBB......#',
  '###################'
];
const brain=[
  '###################',
  '#......GGGGG......#',
  '#.###.........###.#',
  '#.#....#####....#.#',
  '#...##.#...#.##...#',
  '#.#.#....#....#.#.#',
  '#.#.#.##.#.##.#.#.#',
  '#...#..#...#..#...#',
  '#.#.#.........#.#.#',
  '#.......#.#.......#',
  '#..A.##.#.#.##.P..#',
  '#.....#.....#.....#',
  '#.#.#.#.###.#.#.#.#',
  '#.#.#...#.#...#.#.#',
  '#...###.....###...#',
  '#......BBBBB......#',
  '###################'
];
const stomach=[
  '###################',
  '#......GGGGG......#',
  '#...##.......##...#',
  '#...##.......##...#',
  '#......##.##......#',
  '#.###..##.##..###.#',
  '#.###.........###.#',
  '#.....#######.....#',
  '#..#...........#..#',
  '#....#.......#....#',
  '#..A.#.##.##.#.P..#',
  '#......##.##......#',
  '###..#.#...#.#..###',
  '#....#.......#....#',
  '#..#...........#..#',
  '#......BBBBB......#',
  '###################'
];
export const arenas=[
  {name:'Heart',tiles:heart},
  {name:'Lungs',tiles:lungs},
  {name:'Brain',tiles:brain},
  {name:'Stomach',tiles:stomach}
];
export let tiles=heart;
export function selectArena(id){tiles=arenas[id].tiles;}
export const size=4,cols=tiles[0].length,rows=tiles.length;
export const sites=[{x:14,z:42,name:'A'},{x:62,z:42,name:'B'}];
export const start=i=>64+24*i;
export const squad=8,players=2*squad;
export const names=['Vega','Pulse','Ember','Echo','Blaze','Nova','Rook','Flint','Runner','Spitter','Stalker','Brute','Apex','Runner II','Spitter II','Stalker II'];
export const difficulty=['Easy','Medium','Hard','Hard','Elite'];
// Germs past the fifth repeat the breeds in order.
export const breeds=5,brute=squad+3,apex=squad+4;
export const breed=n=>(n-squad)%breeds;
// Float offsets shared with simulation.blood; two hunter rows follow the roster.
// The expansion block after the pathfinding scratch space also matches it.
export const mapOffset=4848,words=5840;
// Match options and per-fighter tallies, in the block after the impact ring.
export const level=1640,match=1641,deaths=1650,wait=1666,guard=1682;
// How low each fighter crouches, and the health each Germ started with.
export const low=1698,virusHealth=1794;
// Rooms: the live human, room flag, step count, which humans' turret, hunters
// and airstrike are on show, pings, seats, input rows, event owners, parked
// per-human blocks and chosen weapons.
export const self=1642,room=1643,tickCount=1645,shown=1646,pings=1714,humans=1730,inputs=1810,owners=1970,contexts=3290,contextSize=96,guns=4826;
// Ring of impacts for effects and sound: kind, x, y, z, direction x and z,
// victim, force. The host remembers how many it has already played.
export const impacts=1384,impactCount=1383,impactSlots=32;
export const hit={body:1,head:2,tissue:3,kill:4,acid:5,strike:6,miss:7};
export const rewards=['Scan','WBC pair','Shield','Overdrive'];
export const stocks=[22,23,43,44],effects=[24,25,41,42];
export function solid(x,z){return tiles[Math.floor(z/size)]?.[Math.floor(x/size)]==='#';}
