// Order matches the weapon ids in simulation.blood.
export const weapons=[
  {name:'Bio-Rifle',xp:0},
  {name:'Plasma SMG',xp:0},
  {name:'Hemoglobin Shotgun',xp:100},
  {name:'Antibody Sniper',xp:250},
  {name:'Acid Launcher',xp:450},
  {name:'Pulse Blade',xp:0}
];
const ranks=[
  {name:'Recruit',xp:0},
  {name:'Defender',xp:100},
  {name:'Hunter',xp:250},
  {name:'Specialist',xp:450},
  {name:'Immune Commander',xp:700}
];
export function rankOf(xp){
  const k=ranks.findLastIndex(rank=>xp>=rank.xp);
  const {name,xp:floor}=ranks[k],next=ranks[k+1];
  return {name,next,level:k+1,progress:next?(xp-floor)/(next.xp-floor):1};
}
export const killXP=25;
// Storage throws when the browser blocks site data; the game stays playable.
const key='bloodrush:xp';
export function loadXP(){
  try{
    const xp=Number(localStorage.getItem(key));
    return Number.isSafeInteger(xp) && xp>0?xp:0;
  }catch{return 0;}
}
export function saveXP(xp){
  try{localStorage.setItem(key,xp);}catch{}
}
