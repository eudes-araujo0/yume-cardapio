import assert from 'node:assert/strict';
import { dayPlan, serviceAt } from '../schedule.js';
import { addTimeBlock, removeTimeBlock, timeBlocks } from '../time-blocks.js';

const settings={
  breakfastStart:'06:30', breakfastEnd:'09:30',
  holidayBreakfastStart:'07:00', holidayBreakfastEnd:'10:00',
  dinnerStart:'18:00', dinnerEnd:'23:00',
  periodOverride:'auto', openOrders:'true'
};

const sundayMorning=serviceAt(new Date('2026-11-22T11:00:00Z'),settings);
const sundayNight=serviceAt(new Date('2026-11-22T22:00:00Z'),settings);
assert.equal(sundayMorning.plan.sunday,true);
assert.equal(sundayMorning.period,'breakfast');
assert.equal(sundayNight.period,'dinner');
assert.equal(sundayNight.acceptingOrders,true);
assert.equal(dayPlan('2026-11-22',settings).closed,false);

const monday=serviceAt(new Date('2026-11-23T22:00:00Z'),settings);
assert.equal(monday.plan.monday,true);
assert.equal(monday.plan.closed,true);
assert.equal(monday.period,'closed');
assert.equal(monday.acceptingOrders,false);
assert.equal(monday.nextOpening,'Amanhã às 06:30 · café da manhã');
assert.equal(dayPlan('2026-11-23',settings,[{date:'2026-11-23',kind:'regular',name:'Dia comum'}]).closed,true);

const exceptionalDinner=[{date:'2026-11-15',kind:'dinner',name:'Abertura excepcional'}];
const openSunday=serviceAt(new Date('2026-11-15T21:00:00Z'),settings,exceptionalDinner);
assert.equal(openSunday.plan.sunday,true);
assert.equal(openSunday.plan.closed,false);
assert.equal(openSunday.plan.breakfastOpen,false);
assert.equal(openSunday.period,'dinner');
assert.equal(openSunday.acceptingOrders,true);
assert.equal(openSunday.nextTransitionMs,5*60*60*1000+150);
assert.equal(serviceAt(new Date('2026-11-15T13:00:00Z'),settings,exceptionalDinner).nextOpening,'Hoje às 18:00 · sushi e jantar');
assert.equal(serviceAt(new Date('2026-11-15T13:00:00Z'),settings,[{date:'2026-11-15',kind:'closed',name:'Fechado'}]).acceptingOrders,false);
assert.equal(serviceAt(new Date('2026-11-15T21:00:00Z'),settings,[{date:'2026-11-15',kind:'open',name:'Aberto'}]).acceptingOrders,true);
assert.equal(serviceAt(new Date('2026-11-15T21:00:00Z'),settings,exceptionalDinner).nextOpeningByPeriod.breakfast,'na terça-feira às 06:30');

const saturdayDinner=serviceAt(new Date('2026-11-01T01:00:00Z'),settings);
assert.equal(saturdayDinner.period,'dinner');
assert.equal(saturdayDinner.acceptingOrders,true);
assert.equal(saturdayDinner.nextTransitionMs,60*60*1000+150);
assert.equal(saturdayDinner.nextOpeningMs,(8*60+30)*60*1000+150);
const saturdayLate=serviceAt(new Date('2026-11-01T02:30:00Z'),settings);
assert.equal(saturdayLate.nextOpening,'Amanhã às 06:30 · café da manhã');

const mondayBreakfast=serviceAt(new Date('2026-11-02T11:00:00Z'),settings);
assert.equal(mondayBreakfast.period,'closed');
assert.equal(mondayBreakfast.acceptingOrders,false);

// O dono ainda pode liberar um turno manualmente pelo painel.
assert.equal(serviceAt(new Date('2026-11-23T11:00:00Z'),{...settings,periodOverride:'dinner'}).acceptingOrders,true);

const blocked=addTimeBlock('[]',{date:'2026-11-20',start:'19:00',end:'20:00',reason:'Pausa na cozinha'},'pause-1');
assert.equal(timeBlocks(blocked).length,1);
assert.throws(()=>addTimeBlock(blocked,{date:'2026-11-20',start:'19:30',end:'20:30'},'pause-2'),/Já existe uma pausa/);
assert.throws(()=>addTimeBlock(blocked,{date:'2026-11-20',start:'20:00',end:'19:00'},'pause-2'),/intervalo válido/);
const pausedSettings={...settings,timeBlocks:blocked};
const beforePause=serviceAt(new Date('2026-11-20T21:30:00Z'),pausedSettings);
assert.equal(beforePause.period,'dinner');
assert.equal(beforePause.acceptingOrders,true);
assert.equal(beforePause.nextTransitionMs,30*60*1000+150);
const duringPause=serviceAt(new Date('2026-11-20T22:30:00Z'),pausedSettings);
assert.equal(duringPause.period,'closed');
assert.equal(duringPause.acceptingOrders,false);
assert.equal(duringPause.nextOpening,'Hoje às 20:00 · sushi e jantar');
assert.equal(duringPause.nextOpeningByPeriod.dinner,'hoje às 20:00');
assert.equal(duringPause.nextTransitionMs,30*60*1000+150);
assert.equal(duringPause.nextOpeningMs,30*60*1000+150);
assert.equal(serviceAt(new Date('2026-11-20T23:00:00Z'),pausedSettings).acceptingOrders,true);
assert.equal(serviceAt(new Date('2026-11-20T22:30:00Z'),{...pausedSettings,periodOverride:'dinner'}).acceptingOrders,false);
assert.equal(dayPlan('2026-11-20',pausedSettings).blocks.length,1);
assert.equal(timeBlocks(removeTimeBlock(blocked,'pause-1')).length,0);
const openingPause=addTimeBlock('[]',{date:'2026-11-20',start:'17:00',end:'19:00'},'pause-2');
assert.equal(serviceAt(new Date('2026-11-20T21:30:00Z'),{...settings,timeBlocks:openingPause}).nextOpening,'Hoje às 19:00 · sushi e jantar');
const closingPause=addTimeBlock('[]',{date:'2026-11-20',start:'22:00',end:'23:30'},'pause-3');
assert.equal(serviceAt(new Date('2026-11-21T01:30:00Z'),{...settings,timeBlocks:closingPause}).nextOpening,'Amanhã às 06:30 · café da manhã');
assert.equal(serviceAt(new Date('2026-11-20T22:30:00Z'),{...pausedSettings,periodOverride:'closed'}).acceptingOrders,false);

