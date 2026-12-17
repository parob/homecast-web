---
title: Tiles
description: A tile is a picture Homecast draws from your home and keeps up to date. Pick a ready-made one, ask Agent for one, and show it in the Apple Home app.
date: 2026-12-11
category: news
author: Rob Parker
cover: /blog/tiles/agent.webp
coverAlt: The Homecast dashboard with two tiles at the top of the home and Agent beside it showing the tile it has just made
tags: [tiles, apple-home, agent, dashboard]
---

A tile is a picture Homecast draws from your home and keeps up to date. One says what needs you right now. Another shows a room at a glance, or graphs the temperature over the last day. Tiles sit on the dashboard beside your accessories, and a tile can also be shown in the Apple Home app.

Tiles are not switched on for every account yet. [The demo](/demo) has them, so you can try everything below without signing up.

![The Homecast dashboard with two tiles at the top of the home and Agent beside it showing the tile it has just made](/blog/tiles/agent.webp "Two tiles Agent made on the demo home: what needs you, and the home's temperature over a day.")

## Start from a ready-made tile

Open the menu at the top right, choose **Create**, then **Tile**. There are twelve ready-made tiles, and each is drawn from your own home before you pick it, so you see what you would get. A few ask a question first: Room now asks which room.

![Twelve ready-made tiles in the New tile sheet: What needs me, Room now, Warmest rooms, Doors and locks, Lights, Rooms, Batteries, Home temperature, Rooms compared, Reading with its day, Clock and A note](/blog/tiles/ready-made.webp "The ready-made tiles, drawn from the demo home.")

What needs me is the one to start with. It shows the most pressing thing in the home: water or smoke first, then anything open or unlocked, then anything not responding, then low batteries. When nothing needs you it shows the time.

## Ask Agent for one

Agent can make a tile from a description: "Make a tile with the home's temperature over the last day." It tries the tile against your home before saving it, then shows you the picture with an Undo. It can change a tile you already have as well: "Change that tile to show the last week."

In the demo, Agent offers these as buttons once you have asked it something.

## Show it in Apple Home

Switch on **Show in Apple Home** and the tile appears in the Home app, for everyone in your Apple Home. It appears as a camera, because the Home app has no other kind of accessory that shows a picture of your choosing. The picture is a still: the Home app asks for a new one about every 10 seconds when you are at home and about once a minute when you are away.

Your home has to be added to Apple Home from Homecast first, and it needs a home hub (an Apple TV or HomePod). The [tiles guide](https://docs.homecast.cloud/guides/tiles) has the steps.

## A tile shows, it does not press

A tile has no buttons and remembers nothing between pictures. When one needs something pressed or remembered, such as whether the dog has been fed, it reads a [virtual accessory](https://docs.homecast.cloud/guides/virtual-accessories): a switch, a counter or a timer that is in your home in its own right, where Siri and your automations can use it too.

## Write your own

A tile is drawn by a small JavaScript program. With Developer Mode on, **View code** on any tile shows its program and tries it as you type, as the whole picture, as Apple Home crops it and as a small card.

This one counts the lights that are on in each room:

```js
export function draw({ home }) {
  const rooms = home.rooms
    .map((room) => {
      const on = room.accessories
        .where('on')
        .filter((a) => a.kind === 'light').length;
      return { label: room.name, value: on, text: String(on) };
    })
    .filter((room) => room.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 4);

  if (!rooms.length) {
    return tile({ title: 'Lights', tone: 'night', body: words('All off') });
  }
  return tile({ title: 'Lights on', tone: 'active', body: bars(rooms) });
}
```

![The code view with that program on the left and the tile it draws on the right, as a picture, as Apple Home crops it and as a small card](/blog/tiles/code.webp "The program above in the code view, tried against the demo home.")

A program cannot reach the network or keep anything. It is handed the home and returns a picture. The [reference](https://docs.homecast.cloud/guides/tile-programs) lists what it is handed and every piece it can draw with.
