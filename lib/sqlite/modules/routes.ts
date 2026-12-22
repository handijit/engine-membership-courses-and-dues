import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { ROUTE } from "@handijitcom/engine-membership-courses-and-dues";
import { z } from "zod";

import { day, id } from "../input";
import type { Routes } from "../routes";
import type { MembershipWorld } from "../world";

const run = z.enum(["outbound", "return"]);
const stop = id.nullable().default(null);

/** `routes`: the school service, who rides, and what is told to the driver. */
const routesModule = (
  { bridge, operations }: MembershipWorld,
  routes: Routes
): OperationTable => ({
  ...bridge(ROUTE.id, routes.record),
  ...operationTable(operations, "routes", {
    "routes.stops": operation({
      input: z.object({ route: id }),
      run: ({ route }) => routes.stops(route),
    }),
    "routes.passengers": operation({
      input: z.object({ route: id }),
      run: ({ route }) => routes.passengers(route),
    }),
    // Without a stop either way they are taken off the route.
    "routes.passenger.set": operation({
      input: z.object({
        route: id,
        contact: id,
        outbound: stop,
        return: stop,
        days: z
          .array(z.number().int().min(1).max(7))
          .min(1, "En az bir gün seçin.")
          .default([1, 2, 3, 4, 5]),
      }),
      undo: "Servis yolcusu",
      run: (given) => {
        routes.setPassenger(given);
        return routes.passengers(given.route);
      },
    }),
    "routes.day": operation({
      input: z.object({ route: id, day }),
      run: ({ route, day: on }) => routes.day(route, on),
    }),
    "routes.change": operation({
      input: z.object({
        contact: id,
        day,
        run: run.default("return"),
        kind: z.enum(["early_leave", "parent_pickup"]),
        time: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saati 15:30 gibi yazın.")
          .nullable()
          .default(null),
      }),
      write: true,
      run: routes.change,
    }),
    "routes.change.reverse": operation({
      input: z.object({ change: id }),
      write: true,
      run: ({ change }) => routes.takeBack(change),
    }),
    "routes.boarding.enter": operation({
      input: z.object({
        route: id,
        day,
        run,
        boarded: z.array(id).max(500),
      }),
      write: true,
      run: (given) => {
        routes.enter(given);
        return routes.day(given.route, given.day);
      },
    }),
  }),
});

export { routesModule };
