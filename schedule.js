// Horários e feriados de Palmares/PE. Datas locais sempre em America/Sao_Paulo.
import { timeBlocks } from './time-blocks.js';
const fixedHolidays = new Map([
  ['01-01', 'Confraternização Universal'], ['03-06', 'Data Magna de Pernambuco'],
  ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalhador'],
  ['06-09', 'Emancipação de Palmares'], ['06-24', 'São João em Palmares'],
  ['09-07', 'Independência do Brasil'], ['10-12', 'Nossa Senhora Aparecida'],
  ['11-02', 'Finados'], ['11-15', 'Proclamação da República'],
  ['11-20', 'Consciência Negra'], ['12-08', 'Nossa Senhora da Conceição em Palmares'],
  ['12-25', 'Natal']
]);

function easterSunday(year) {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4;
  const f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4;
  const l=(32+2*e+2*i-h-k+7)%7,m=Math.floor((a+11*h+22*l)/451);
  const month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
  return new Date(Date.UTC(year,month-1,day));
}
const iso = d => d.toISOString().slice(0,10);
const shiftDay = (day, offset) => {const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+offset);return iso(d);};
const thirdMondayJuly = year => {const first=new Date(Date.UTC(year,6,1)).getUTCDay();return `${year}-07-${String(1+(8-first)%7+14).padStart(2,'0')}`;};

export function holidayFor(day, specialDates=[]) {
  const override=specialDates.find(x=>x.date===day);
  if(override) return override.kind==='holiday'?{name:override.name,scope:'manual'}:null;
  const year=Number(day.slice(0,4));
  if(day===thirdMondayJuly(year))return {name:'Dia dos Comerciários em Palmares',scope:'municipal'};
  const goodFriday=easterSunday(year);goodFriday.setUTCDate(goodFriday.getUTCDate()-2);
  if(day===iso(goodFriday))return {name:'Paixão de Cristo',scope:'nacional'};
  const name=fixedHolidays.get(day.slice(5));
  if(!name)return null;
  const scope=['03-06'].includes(day.slice(5))?'estadual':['06-09','06-24','12-08'].includes(day.slice(5))?'municipal':'nacional';
  return {name,scope};
}
export function dayPlan(day, settings, specialDates=[]) {
  const override=specialDates.find(x=>x.date===day);
  const holiday=holidayFor(day,specialDates);
  const sunday=new Date(`${day}T12:00:00Z`).getUTCDay()===0;
  const monday=new Date(`${day}T12:00:00Z`).getUTCDay()===1;
  const special=!!holiday;
  const closed=override?.kind==='closed'||(monday&&!['open','breakfast','dinner'].includes(override?.kind));
  const breakfastOpen=!closed&&override?.kind!=='dinner';
  const dinnerOpen=!closed&&override?.kind!=='breakfast';
  return {date:day,sunday,monday,closed,breakfastOpen,dinnerOpen,blocks:timeBlocks(settings.timeBlocks).filter(block=>block.date===day).map(({start,end})=>({start,end})),overrideKind:override?.kind||'',holiday,special,breakfastStart:special?settings.holidayBreakfastStart:settings.breakfastStart,
    breakfastEnd:special?settings.holidayBreakfastEnd:settings.breakfastEnd,
    dinnerStart:settings.dinnerStart,dinnerEnd:settings.dinnerEnd};
}
function nextOpenDay(day,settings,specialDates,period){
  for(let offset=1;offset<=370;offset++){
    const plan=dayPlan(shiftDay(day,offset),settings,specialDates);
    if(!plan.closed&&(!period||period==='breakfast'&&plan.breakfastOpen||period==='dinner'&&plan.dinnerOpen))return {plan,offset};
  }
  throw new Error('Nenhum dia de atendimento encontrado.');
}
function nextDayLabel({plan,offset},capital=false){
  if(offset===1)return capital?'Amanhã':'amanhã';
  const weekday=new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'UTC'}).format(new Date(`${plan.date}T12:00:00Z`));
  return `${capital?'Na':'na'} ${weekday}`;
}
export function localStamp(date=new Date()) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
  return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`,second:Number(parts.second)};
}
const seconds=value=>Number(value.slice(0,2))*3600+Number(value.slice(3))*60;
function periodAt(plan,time,settings){
  let period=plan.closed?'closed':plan.breakfastOpen&&time>=plan.breakfastStart&&time<plan.breakfastEnd?'breakfast':plan.dinnerOpen&&time>=plan.dinnerStart&&time<plan.dinnerEnd?'dinner':'closed';
  if(settings.periodOverride!=='auto')period=settings.periodOverride;
  if(plan.blocks.some(block=>time>=block.start&&time<block.end))period='closed';
  return period;
}
function nextAvailable(day,time,settings,specialDates,wanted){
  if(settings.periodOverride==='closed'||settings.periodOverride!=='auto'&&wanted&&wanted!==settings.periodOverride)return null;
  for(let offset=0;offset<=370;offset++){
    const plan=dayPlan(shiftDay(day,offset),settings,specialDates);
    const candidates=[
      ...(settings.periodOverride!=='auto'&&settings.periodOverride!=='closed'?['00:00']:[]),
      ...(plan.breakfastOpen?[plan.breakfastStart]:[]),
      ...(plan.dinnerOpen?[plan.dinnerStart]:[]),
      ...plan.blocks.map(block=>block.end)
    ];
    for(const start of [...new Set(candidates)].sort()){
      if(offset===0&&start<=time)continue;
      const period=periodAt(plan,start,settings);
      if(period!=='closed'&&(!wanted||period===wanted))return {plan,offset,start,period};
    }
  }
  return null;
}
export function serviceAt(date,settings,specialDates=[]) {
  const local=localStamp(date),plan=dayPlan(local.date,settings,specialDates);
  const t=local.time;
  const period=periodAt(plan,t,settings);
  const browsePeriod=period==='closed'?'all':period;
  const next=nextAvailable(local.date,t,settings,specialDates);
  const nextBreakfast=nextAvailable(local.date,t,settings,specialDates,'breakfast');
  const nextDinner=nextAvailable(local.date,t,settings,specialDates,'dinner');
  const label=slot=>slot.period==='breakfast'?'café da manhã':'sushi e jantar';
  const nextOpening=period==='closed'?(next?`${next.offset===0?'Hoje':nextDayLabel(next,true)} às ${next.start} · ${label(next)}`:'após liberação no painel'):'';
  const nextOpeningByPeriod={
    breakfast:nextBreakfast?`${nextBreakfast.offset===0?'hoje':nextDayLabel(nextBreakfast)} às ${nextBreakfast.start}`:'após liberação no painel',
    dinner:nextDinner?`${nextDinner.offset===0?'hoje':nextDayLabel(nextDinner)} às ${nextDinner.start}`:'após liberação no painel'
  };
  const nowSeconds=seconds(t)+local.second;
  const boundaries=[...(plan.breakfastOpen?[plan.breakfastStart,plan.breakfastEnd]:[]),...(plan.dinnerOpen?[plan.dinnerStart,plan.dinnerEnd]:[]),...plan.blocks.flatMap(block=>[block.start,block.end])].map(seconds).filter(value=>value>nowSeconds);
  const nextBoundary=boundaries.length?Math.min(...boundaries):next?next.offset*86400+seconds(next.start):0;
  const nextTransitionMs=nextBoundary?(nextBoundary-nowSeconds)*1000+150:0;
  const nextOpeningMs=next?(next.offset*86400+seconds(next.start)-nowSeconds)*1000+150:0;
  return {period,browsePeriod,plan,localTime:t,localDate:local.date,nextOpening,nextOpeningByPeriod,nextTransitionMs,nextOpeningMs,acceptingOrders:period!=='closed'&&settings.openOrders==='true'};
}

export function calendarDays(year,month,settings,specialDates=[]) {
  const days=new Date(Date.UTC(year,month,0)).getUTCDate();
  return Array.from({length:days},(_,i)=>dayPlan(`${year}-${String(month).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`,settings,specialDates));
}

