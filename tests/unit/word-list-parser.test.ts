import { describe, expect, it } from 'vitest';
import { formatWordEntryForPrompt, parseWordListInput } from '@/core/utils/wordList';

describe('parseWordListInput', () => {
  it('parses the exact ChatGPT/Notion multi-section TSV table and skips headers/prose', () => {
    const sample = `Từ / cụm từ\tNghĩa chính xác trong ngữ cảnh
steppe\tthảo nguyên, thường là vùng đồng cỏ khô
rally\tphục hồi, hồi phục
steer\tđiều hướng, chuyển hướng
fare\txoay xở, đạt kết quả (thường trong fare well/badly)
distinction\tsự khác biệt; danh hiệu khi dùng trong a distinction
fringe\trìa, vùng ven
count\tcó giá trị, có tầm quan trọng
conserve\tbảo tồn, tiết kiệm
exacting\tđòi hỏi cao, khắt khe
fixation\tsự ám ảnh, sự chú tâm quá mức
increment\tmức tăng, lượng tăng thêm
overturn\tlật ngược; bác bỏ (một quyết định/phán quyết)
contentious\tgây tranh cãi
dispute\ttranh chấp; phản bác, tranh luận
contraction\tsự co lại, thu hẹp
stray from\tđi chệch khỏi, lệch khỏi
grave\tnghiêm trọng, trầm trọng
swollen\tsưng, phình to
cut off from\tbị tách biệt khỏi, bị ngăn cách với
flurry of\tmột loạt hoạt động/sự kiện diễn ra dồn dập
misread\tđọc sai, hiểu sai
notion\tquan niệm, ý niệm
raise an eyebrow\ttỏ vẻ ngạc nhiên hoặc nghi ngờ
quarrel\tcuộc cãi vã; tranh cãi
2. Những cụm từ cần phân biệt
Đây là phần tôi muốn bạn đặc biệt lưu ý:
Cụm từ\tĐiểm cần nhớ
run short of\tkhông còn đủ, sắp cạn
upward of\thơn, vượt quá một mức
as many as\tlên tới, nhấn mạnh số lượng lớn
a handful of\tmột số ít, một nhúm
mass mortality event\tsự kiện tử vong hàng loạt
decisive issue\tvấn đề mang tính quyết định
notions of\tnhững quan niệm về
strays from\tđi chệch khỏi`;

    const res = parseWordListInput(sample);
    expect(res.entries).toHaveLength(32);
    expect(res.withHints).toBe(32);
    expect(res.skippedLines).toBe(4); // 2 table headers + 1 numbered VN heading + 1 VN intro

    expect(res.entries[0]).toEqual({
      term: 'steppe',
      hint: 'thảo nguyên, thường là vùng đồng cỏ khô',
    });
    expect(res.entries[4]).toEqual({
      term: 'distinction',
      hint: 'sự khác biệt; danh hiệu khi dùng trong a distinction',
    });
    expect(res.entries[res.entries.length - 1]).toEqual({
      term: 'strays from',
      hint: 'đi chệch khỏi',
    });

    expect(formatWordEntryForPrompt(res.entries[0]!)).toContain(
      'steppe (target Vietnamese meaning/context: thảo nguyên, thường là vùng đồng cỏ khô)'
    );
  });

  it('handles Markdown tables, STT columns, glossary lines, and hyphenated terms cleanly', () => {
    const raw = `
| STT | Term | Meaning |
| --- | --- | --- |
| 1 | long-term | dài hạn, lâu dài |
| 2 | cut-off point | điểm cắt |
- mitigate: làm dịu, giảm nhẹ
• bear the brunt of — gánh chịu hậu quả nặng nề nhất
1. substantial, imperative; coherent
`;
    const res = parseWordListInput(raw);
    expect(res.entries.map((e) => e.term)).toEqual([
      'long-term',
      'cut-off point',
      'mitigate',
      'bear the brunt of',
      'substantial',
      'imperative',
      'coherent',
    ]);
    expect(res.withHints).toBe(4);
  });

  it('supports unlimited lists over 100 items without truncation', () => {
    const list = Array.from({ length: 150 }, (_, i) => `term${i}\tnghĩa số ${i}`).join('\n');
    const res = parseWordListInput(list);
    expect(res.entries).toHaveLength(150);
    expect(res.withHints).toBe(150);
  });
});
