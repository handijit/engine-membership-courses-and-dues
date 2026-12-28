/** How long, the way it is said: "25 dk", "4 sa 20 dk". */
const lasting = (minutes: number): string =>
  [
    ...(minutes >= 60 ? [`${String(Math.floor(minutes / 60))} sa`] : []),
    ...(minutes < 60 || minutes % 60 > 0 ? [`${String(minutes % 60)} dk`] : []),
  ].join(" ");

export { lasting };
