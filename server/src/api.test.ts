import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { openDb } from "./db.js";

const H = 3600_000;
// Saturday 10:00 Vietnam time (outside the blocked Mon–Fri 9–18 window); +48h is a Monday 10:00
let t0 = Math.ceil(Date.now() / (24 * H)) * 24 * H - 7 * H;
while (new Date(t0 + 7 * H).getUTCDay() !== 6) t0 += 24 * H;
t0 += 10 * H;

async function setup() {
  const app = createApp(openDb(":memory:"));
  const { id, organizerToken } = (await request(app).post("/api/events").send({ title: "Ăn tối", organizerName: "An" })).body;
  const admin = { "x-organizer-token": organizerToken };
  expect((await request(app).get("/api/current")).body.id).toBe(id);
  const pid = (await request(app).post(`/api/events/${id}/join`).send({ name: "Bình" })).body.participantId;
  const guest = { "x-participant-id": pid };
  return { app, id, admin, guest };
}

describe("admin key", () => {
  it("is required to create an event only when configured", async () => {
    const app = createApp(openDb(":memory:"), { adminKey: "s3cret" });
    const body = { title: "t", organizerName: "An" };
    await request(app).post("/api/events").send(body).expect(403);
    await request(app).post("/api/events").send({ ...body, adminKey: "nope" }).expect(403);
    await request(app).post("/api/events").send({ ...body, adminKey: "s3cret" }).expect(201);
  });
});

describe("admin proposes, guest accepts or counter-proposes", () => {
  it("full flow", async () => {
    const { app, id, admin, guest } = await setup();
    const s1 = (await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0, end: t0 + 2 * H }).expect(201)).body.id;
    await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0 + H, end: t0 + 3 * H }).expect(400); // overlap
    // finalizing an un-accepted admin slot is refused
    await request(app).post(`/api/events/${id}/finalize`).set(admin).send({ slotId: s1 }).expect(400);
    await request(app).put(`/api/events/${id}/slots/${s1}/accept`).set(admin).send({ status: "accepted" }).expect(403);
    await request(app).put(`/api/events/${id}/slots/${s1}/accept`).set(guest).send({ status: "accepted" }).expect(200);
    await request(app).put(`/api/events/${id}/slots/${s1}/accept`).set(guest).send({ status: "maybe" }).expect(400);
    // declining is visible to the admin and blocks finalizing that slot
    await request(app).put(`/api/events/${id}/slots/${s1}/accept`).set(guest).send({ status: "declined" }).expect(200);
    const dec = (await request(app).get(`/api/events/${id}`)).body.slots[0];
    expect([dec.accepted, dec.declined]).toEqual([false, true]);
    await request(app).post(`/api/events/${id}/finalize`).set(admin).send({ slotId: s1 }).expect(400);
    await request(app).put(`/api/events/${id}/slots/${s1}/accept`).set(guest).send({ status: "accepted" }).expect(200);
    const g1 = (await request(app).post(`/api/events/${id}/slots`).set(guest).send({ start: t0 + 24 * H, end: t0 + 26 * H }).expect(201)).body.id;
    let ev = (await request(app).get(`/api/events/${id}`)).body;
    expect(ev.guestName).toBe("Bình");
    expect(ev.slots.map((s: any) => [s.by, s.accepted])).toEqual([["admin", true], ["guest", false]]);
    // only the author can delete
    await request(app).delete(`/api/events/${id}/slots/${s1}`).set(guest).expect(403);
    await request(app).post(`/api/events/${id}/finalize`).set(guest).send({ slotId: s1 }).expect(403);
    await request(app).get(`/api/events/${id}/event.ics`).expect(404);
    await request(app).post(`/api/events/${id}/finalize`).set(admin).send({ slotId: g1 }).expect(200); // guest's slot can be chosen directly
    await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0 + 48 * H, end: t0 + 49 * H }).expect(409); // locked
    expect((await request(app).get(`/api/events/${id}/event.ics`).expect(200)).text).toContain("BEGIN:VEVENT");
    await request(app).post(`/api/events/${id}/finalize`).set(admin).send({ slotId: null }).expect(200);
    await request(app).delete(`/api/events/${id}/slots/${g1}`).set(guest).expect(200);
    ev = (await request(app).get(`/api/events/${id}`)).body;
    expect(ev.slots).toHaveLength(1);
  });

  it("lets the author resize a slot, which resets the other side's answer", async () => {
    const { app, id, admin, guest } = await setup();
    const s1 = (await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0, end: t0 + 2 * H }).expect(201)).body.id;
    const s2 = (await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0 + 3 * H, end: t0 + 4 * H }).expect(201)).body.id;
    await request(app).put(`/api/events/${id}/slots/${s1}/accept`).set(guest).send({ status: "accepted" }).expect(200);
    const url = `/api/events/${id}/slots/${s1}`;
    await request(app).put(url).set(guest).send({ start: t0, end: t0 + 3 * H }).expect(403);
    await request(app).put(url).send({ start: t0, end: t0 + 3 * H }).expect(403);
    await request(app).put(url).set(admin).send({ start: t0, end: t0 + 4 * H }).expect(400); // runs into the other slot
    await request(app).put(url).set(admin).send({ start: t0, end: t0 + 5 * 60_000 }).expect(400);
    await request(app).put(url).set(admin).send({ start: t0 + 48 * H, end: t0 + 49 * H }).expect(400); // Monday 10:00
    await request(app).put(url).set(admin).send({ start: t0 + H, end: t0 + 3 * H - 15 * 60_000 }).expect(200);
    const slot = (await request(app).get(`/api/events/${id}`)).body.slots.find((s: any) => s.id === s1);
    expect([slot.start, slot.end, slot.accepted, slot.declined]).toEqual([t0 + H, t0 + 3 * H - 15 * 60_000, false, false]);
    void s2;
  });

  it("allows only one guest and rejects strangers and bad slots", async () => {
    const { app, id, admin } = await setup();
    await request(app).post(`/api/events/${id}/join`).send({ name: "Chi" }).expect(409);
    await request(app).post(`/api/events/${id}/join`).set(admin).send({ name: "x" }).expect(400);
    await request(app).post(`/api/events/${id}/slots`).send({ start: t0, end: t0 + H }).expect(403);
    await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0 + 1, end: t0 + H }).expect(400);
    // Monday 10:00–11:00 and Friday 17:00–19:00 touch working hours; Friday 18:00–20:00 does not
    await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0 + 48 * H, end: t0 + 49 * H }).expect(400);
    await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0 + 127 * H, end: t0 + 129 * H }).expect(400);
    await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0 + 128 * H, end: t0 + 130 * H }).expect(201);
    await request(app).post(`/api/events/${id}/slots`).set(admin).send({ start: t0, end: t0 + 15 * 60_000 }).expect(400);
    await request(app).post("/api/events").send({ title: "", organizerName: "An" }).expect(400);
  });
});
