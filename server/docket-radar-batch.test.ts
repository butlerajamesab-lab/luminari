import { describe, expect, it, vi } from "vitest";
import { read_bounded_radar_rows } from "./docket-radar-batch";
import { readFileSync } from "node:fs";

describe("bounded radar request", () => {
 it("deduplicates, processes every batch sequentially, and preserves all returned rows", async () => {
   const ids = Array.from({length: 121}, (_, i) => i + 1);
   let time = 0;
   const read = vi.fn(async (batch: number[], budget: number) => {
     time += 100;
     expect(batch.length).toBeLessThanOrEqual(50);
     expect(budget).toBeLessThanOrEqual(4000);
     return batch;
   });
   expect(await read_bounded_radar_rows([...ids,1,51],read,()=>time)).toEqual(ids);
   expect(read.mock.calls.map(c=>c[0].length)).toEqual([50,50,21]);
   expect(read.mock.calls.map(c=>c[1])).toEqual([4000,3900,3800]);
 });
 it("stops on request exhaustion without running another batch", async () => {
   let time=0;
   const read=vi.fn(async (batch:number[])=>{time+=3800;return batch;});
   await expect(read_bounded_radar_rows(Array.from({length:100},(_,i)=>i),read,()=>time)).rejects.toThrow("docket_radar_request_budget_exhausted");
   expect(read).toHaveBeenCalledTimes(1);
 });
 it("does not retry a failed batch or read an empty request", async()=>{
   const read=vi.fn(async()=>{throw new Error("timeout")});
   expect(await read_bounded_radar_rows([],read)).toEqual([]);
   await expect(read_bounded_radar_rows([1,2],read)).rejects.toThrow("timeout");
   expect(read).toHaveBeenCalledTimes(1);
 });
 it("uses server-side cancellation without the queue circuit",()=>{
   const source=readFileSync("server/queue-db-diagnostics.ts","utf8");
   expect(source).toContain('|| label === "docket_radar_state_projection"');
   expect(source).toContain("set_config('statement_timeout'");
   expect(source).toContain("return queue_managed_label(label)");
 });
});
