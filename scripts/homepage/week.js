// Seven-day example for the Homecast tile engine, using its native graph style.
export const history = { day: { reading: 'temperature', of: 'home', span: '7 days', as: 'average' } }
export function draw({home,history}) {
 const rooms=home.rooms.filter(room=>room.reading('temperature')!=null)
 const title=rooms.length===1?rooms[0].name:'Home average'
 return tile({ title, right:'7 days', body:graph(history.day,{ unit:'°', places:1 }) })
}
