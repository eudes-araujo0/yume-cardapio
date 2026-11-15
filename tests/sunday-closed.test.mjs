import assert from 'node:assert/strict';
import { dayPlan, serviceAt } from '../schedule.js';

const settings={
  breakfastStart:'06:30', breakfastEnd:'09:30',
  holidayBreakfastStart:'07:00', holidayBreakfastEnd:'10:00',
  dinnerStart:'18:00', dinnerEnd:'23:00',
  periodOverride:'auto', openOrders:'true'
};

const sundayMorning=serviceAt(new Date('2026-11-01T11:00:00Z'),settings);
const sundayNight=serviceAt(new Date('2026-11-01T22:00:00Z'),settings);
for(const shift of [sundayMorning,sundayNight]){
  assert.equal(shift.plan.sunday,true);
  assert.equal(shift.plan.closed,true);
  assert.equal(shift.period,'closed');
  assert.equal(shift.browsePeriod,'all');
  assert.equal(shift.acceptingOrders,false);
  assert.equal(shift.nextOpening,'Amanhã às 07:00 · café da manhã'); // Segunda é Finados.
  assert.equal(shift.nextOpeningByPeriod.dinner,'amanhã às 18:00');
  assert.equal(shift.nextTransitionMs,shift.nextOpeningMs);
}
assert.equal(dayPlan('2026-11-01',settings,[{date:'2026-11-01',kind:'regular',name:'Dia comum'}]).closed,true);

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
assert.equal(serviceAt(new Date('2026-11-15T21:00:00Z'),settings,exceptionalDinner).nextOpeningByPeriod.breakfast,'amanhã às 06:30');

const saturdayDinner=serviceAt(new Date('2026-11-01T01:00:00Z'),settings);
assert.equal(saturdayDinner.period,'dinner');
assert.equal(saturdayDinner.acceptingOrders,true);
assert.equal(saturdayDinner.nextTransitionMs,60*60*1000+150);
assert.equal(saturdayDinner.nextOpeningMs,33*60*60*1000+150);
const saturdayLate=serviceAt(new Date('2026-11-01T02:30:00Z'),settings);
assert.equal(saturdayLate.nextOpening,'Na segunda-feira às 07:00 · café da manhã');

const mondayBreakfast=serviceAt(new Date('2026-11-02T11:00:00Z'),settings);
assert.equal(mondayBreakfast.period,'breakfast');
assert.equal(mondayBreakfast.acceptingOrders,true);
assert.equal(mondayBreakfast.nextTransitionMs,120*60*1000+150);

// O dono ainda pode liberar um turno manualmente pelo painel.
assert.equal(serviceAt(new Date('2026-11-01T11:00:00Z'),{...settings,periodOverride:'dinner'}).acceptingOrders,true);

