export const deliveryGroups = [
  {key:'deliveryFeeNear',fee:700,names:[['santa-rosa','Santa Rosa'],['santa-luzia','Santa Luzia'],['santo-onofre','Santo Onofre'],['coab-1','Coab 1'],['coab-2','Coab 2'],['centro','Centro']]},
  {key:'deliveryFeeMiddle',fee:1000,names:[['nova-palmares','Nova Palmares'],['quilombo-1','Quilombo 1'],['quilombo-2','Quilombo 2'],['sierra','Sierra'],['nilton-carneiro','Nilton Carneiro']]},
  {key:'deliveryFeeFar',fee:1200,names:[['quilombo-3','Quilombo 3']]}
];

export function deliveryNeighborhoods(settings={}){
  const listed=deliveryGroups.flatMap(group=>{
    const configured=Number(settings[group.key]);
    const fee=Number.isSafeInteger(configured)&&configured>=0&&configured<=100000?configured:group.fee;
    return group.names.map(([id,name])=>({id,name,fee}));
  });
  return [...listed,{id:'other',name:'Não está na lista',fee:1000}];
}

export function deliveryNeighborhood(settings,id){
  return deliveryNeighborhoods(settings).find(neighborhood=>neighborhood.id===id)||null;
}

export function deliveryNeighborhoodName(neighborhood,typedName){
  if(!neighborhood)return '';
  if(neighborhood.id!=='other')return neighborhood.name;
  const name=String(typedName??'').trim().replace(/\s+/g,' ');
  return name.length>=2&&name.length<=80&&/[\p{L}]/u.test(name)?name:'';
}
