import { describe, expect, it } from "vitest";
import {
  addColumn,
  addRow,
  emptyTable,
  removeColumn,
  removeRow,
  setCell,
  setHeader,
  tableToCsv,
} from "@/lib/tables";

describe("tables", () => {
  it("creates a blank table sized to the requested columns/rows", () => {
    const t = emptyTable("Budget", 3, 2);
    expect(t.headers).toEqual(["Column 1", "Column 2", "Column 3"]);
    expect(t.rows).toEqual([
      ["", "", ""],
      ["", "", ""],
    ]);
    expect(t.name).toBe("Budget");
  });

  it("clamps column count to a safe range and falls back on blank name", () => {
    expect(emptyTable("  ", 0).headers.length).toBe(1);
    expect(emptyTable("x", 999).headers.length).toBe(50);
    expect(emptyTable("   ", 2).name).toBe("Untitled table");
  });

  it("adds a column and extends every row", () => {
    const t = addColumn(emptyTable("t", 2, 1));
    expect(t.headers.length).toBe(3);
    expect(t.rows[0]?.length).toBe(3);
  });

  it("adds a row sized to the current headers", () => {
    const t = addRow(emptyTable("t", 3));
    expect(t.rows).toEqual([["", "", ""]]);
  });

  it("sets a cell value and ignores out-of-range indices", () => {
    const t = addRow(emptyTable("t", 2));
    expect(setCell(t, 0, 1, "hi").rows[0]).toEqual(["", "hi"]);
    expect(setCell(t, 5, 0, "x").rows).toEqual(t.rows);
  });

  it("renames headers and removes rows/columns with a min-column guard", () => {
    let t = emptyTable("t", 2, 2);
    t = setHeader(t, 0, "Name");
    expect(t.headers[0]).toBe("Name");
    t = removeRow(t, 0);
    expect(t.rows.length).toBe(1);
    t = removeColumn(t, 0);
    expect(t.headers).toEqual(["Column 2"]);
    // removing the last remaining column is a no-op
    expect(removeColumn(t, 0).headers.length).toBe(1);
  });

  it("serialises to CSV with quoting for special characters", () => {
    let t = emptyTable("t", 2);
    t = addRow(t);
    t = setCell(t, 0, 0, 'He said "hi"');
    t = setCell(t, 0, 1, "a,b");
    expect(tableToCsv(t).replace(/\r\n/g, "\n")).toBe('Column 1,Column 2\n"He said ""hi""","a,b"');
  });
});
