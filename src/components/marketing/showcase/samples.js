const captures = {
  guestOff: ['guest-off.webp', 'Homecast', 'Guest Mode off.'],
  guestOn: ['guest-on.webp', 'Homecast', 'Guest Mode on.'],


  targetLow: ['number-start.webp', 'Homecast', 'Comfort target set to 20.'],
  targetHigh: ['target-start.webp', 'Homecast', 'Comfort target set to 21.'],





  history: ['focus-history.webp', 'Homecast Analytics', 'Living room lighting and temperature plotted over a day.'],
  chart: ['agent-panel-chart.webp', 'Homecast Agent', 'Agent plots the temperature change in the living room and reports the coolest and warmest times.']
};


const looks={
 ember:['Ember','new-ember-24.jpg','new-ember-168.jpg','area graph'],
 daybreak:['Daybreak','new-daybreak-24.jpg','new-daybreak-168.jpg','area graph'],
 blue:['Blue hour','new-blue-24.jpg','new-blue-168.jpg','bar chart'],
 garden:['Garden','new-garden-24.jpg','new-garden-168.jpg','dial'],
 iris:['Iris','new-iris-24.jpg','new-iris-168.jpg','area graph'],
 lagoon:['Lagoon','new-lagoon-24.jpg','new-lagoon-168.jpg','bar chart'],
 classic:['Classic','new-classic-24.jpg','new-classic-168.jpg','line graph']
};
function tileKey(theme,range){
 return theme==='ember'?range:theme+'-'+range;
}
for(const [key,[name,day,week,kind]] of Object.entries(looks)){
 for(const range of ['day','week']){
  const duration=range==='day'?'24 hours':'7 days';
  captures[tileKey(key,range)]=[range==='day'?day:week,'Homecast · '+name,'Living Room temperature over '+duration+' in a '+kind+'.'];
 }
}

// Seven renders of each ready-made tile, in the same style order as the graph.
const summaries={
 doors: ['Closed doors and a locked front door.', 'new-ember-doors-and-locks.jpg', 'new-daybreak-doors-and-locks.jpg', 'new-blue-doors-and-locks.jpg', 'new-garden-doors-and-locks.jpg', 'new-iris-doors-and-locks.jpg', 'new-lagoon-doors-and-locks.jpg', 'new-classic-doors-and-locks.jpg'],
 roomNow: ['Living room temperature, lights and humidity.', 'new-ember-room-now.jpg', 'new-daybreak-room-now.jpg', 'new-blue-room-now.jpg', 'new-garden-room-now.jpg', 'new-iris-room-now.jpg', 'new-lagoon-room-now.jpg', 'new-classic-room-now.jpg'],
 lights: ['A count and list of lights left on.', 'new-ember-lights-on.jpg', 'new-daybreak-lights-on.jpg', 'new-blue-lights-on.jpg', 'new-garden-lights-on.jpg', 'new-iris-lights-on.jpg', 'new-lagoon-lights-on.jpg', 'new-classic-lights-on.jpg'],
};
for(const [key,[description,...files]] of Object.entries(summaries)){
 Object.keys(looks).forEach((theme,index)=>{
  captures[tileKey(theme,key)]=[files[index],'Homecast · '+looks[theme][0],description];
 });
}

export {captures,looks,summaries,tileKey};
