(()=>{
  const $ = {
    decode: (u8) => new TextDecoder().decode(u8),
    encode: (s) => new TextEncoder().encode(s),
    readVarint(a, o) {
      let v = 0, s = 0;
      while (true) {
        if (o.i >= a.length) throw 0;
        const b = a[o.i++];
        v |= (b & 127) << s;
        if (!(b & 128)) return v >>> 0;
        s += 7;
        if (s > 35) throw 0;
      }
    },
    parse(a) {
      const f = [], o = { i: 0 };
      while (o.i < a.length) {
        const start = o.i, tag = $.readVarint(a, o), no = tag >>> 3, wire = tag & 7;
        if (!no) throw 0;
        let data;
        if (wire === 2) {
          const len = $.readVarint(a, o);
          data = a.subarray(o.i, o.i + len);
          if (data.length !== len) throw 0;
          o.i += len;
        } else if (wire === 1) { data = a.subarray(o.i, o.i + 8); o.i += 8; }
        else if (wire === 5) { data = a.subarray(o.i, o.i + 4); o.i += 4; }
        else if (wire === 0) {
          const vStart = o.i;
          $.readVarint(a, o);
          data = a.subarray(vStart, o.i);
        } else throw 0;
        f.push({ no, wire, data, raw: a.subarray(start, o.i) });
      }
      return f;
    },
    varint(v) {
      const out = [];
      do { let b = v & 127; v >>>= 7; if (v) b |= 128; out.push(b); } while (v);
      return new Uint8Array(out);
    },
    encodeField(no, bytes) {
      return [$.varint((no << 3) | 2), $.varint(bytes.length), bytes];
    },
    concat(arrs) {
      const len = arrs.reduce((s, a) => s + a.length, 0);
      const out = new Uint8Array(len); let p = 0;
      for (const a of arrs) { out.set(a, p); p += a.length; }
      return out;
    }
  };

  try {
    if (!$response.body || Number($response.status) >= 300) return $done();
    let body = new Uint8Array($response.body);
    let changed = false;

    // 递归清理广告字段
    function clean(u8) {
      let fields;
      try { fields = $.parse(u8); } catch { return u8; }
      const out = [];
      for (const f of fields) {
        // adPlacements(7), adSlots(68), paidPromotion(61), adBreakHeartbeatParams 等常见广告字段
        if ([7, 61, 68].includes(f.no) && f.wire === 2) { changed = true; continue; }
        // 常见广告 URL 包含 /pagead/ 或 ad_break
        if (f.wire === 2 && f.data.length) {
          const sub = clean(f.data);
          if (sub !== f.data) { changed = true; out.push(...$.encodeField(f.no, sub)); continue; }
        }
        out.push(f.raw);
      }
      return changed ? $.concat(out) : u8;
    }

    const cleaned = clean(body);
    if (changed && cleaned !== body) body = cleaned;

    // 简单去掉 /pagead/ 字符串所在片段（兜底）
    const text = new TextDecoder().decode(body);
    if (text.includes("/pagead/")) changed = true;

    $done(changed ? { body: body.buffer } : undefined);
  } catch (e) {
    console.log("YouTube clean err: " + e);
    $done();
  }
})();
