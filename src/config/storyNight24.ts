import { PET_SPECIES_LIST, type PetSpecies } from './world';

export type SnowfieldBranch = 'boss' | null;
export type MageBranch = 'magic' | null;
export type RailBranch = 'tracks' | null;
export type FinaleMethod = 'mage' | 'barbarian' | 'pet' | null;

export interface Night24CardChoices {
  snowfield: SnowfieldBranch;
  mageCorner: MageBranch;
  railPond?: RailBranch;
  finale: FinaleMethod;
}

export const CARD_TEMPLATES: ReadonlyArray<readonly [string, string]> = [
  [
    'Giáng Sinh chúc bạn ngủ đủ tám tiếng không cần báo thức và cuối tháng mở tài khoản không bị giật mình.',
    'Chuyện gì năm nay chưa xong thì để sang năm tính tiếp, tối nay cứ ăn ngon trước đã.',
  ],
  [
    'Chúc bạn đêm Noel tắt thông báo thành công và không ai nhắn câu hỏi nhanh cái này xíu lúc mười giờ tối.',
    'Sang năm mới mong lương tăng nhanh hơn giá đồ ăn và việc gấp tự biết đường né bạn ra.',
  ],
  [
    'Ngoài đường tối nay toàn kẹt xe với gió lạnh thôi, ngồi nhà đắp chăn ăn đồ nóng vẫn là quyết định sáng suốt nhất.',
    'Chúc bạn mùa lễ ấm bụng, đỡ tốn tiền oan và không phải trả lời câu bao giờ ổn định.',
  ],
  [
    'Đến tầm này rồi thì Giáng Sinh không chúc mộng mơ nữa, chỉ chúc bạn cột sống khỏe mạnh và đi khám tổng quát chỉ số nào cũng xanh.',
    'Mong năm mới bạn bớt thức khuya vô nghĩa lại mà nếu vẫn thức thì sáng hôm sau không bị đau lưng.',
  ],
  [
    'Chúc bạn mùa lễ hội chốt đơn tỉnh táo, hàng giao tới giống hình trên mạng và số dư tài khoản sống sót qua cả hai cái Tết.',
    'Năm mới làm ít hưởng nhiều thì hơi khó nên chúc bạn làm bao nhiêu đều ra tiền xứng đáng bấy nhiêu.',
  ],
  [
    'Thiệp này viết ngắn thôi cho đỡ sến: chúc bạn ăn ngon, ngủ kỹ, ít gặp người phiền và nhiều ngày rảnh rỗi.',
    'Năm cũ có hơi lộn xộn một chút cũng không sao, miễn bạn vẫn ổn là được rồi.',
  ],
  [
    'Chúc bạn Giáng Sinh vui vẻ và sang năm hoàn thành được mục tiêu của năm nay, vốn là mục tiêu chép lại từ năm ngoái.',
    'Đùa thôi chứ cứ thong thả mà đi, chậm một nhịp cũng chẳng ai phạt đâu.',
  ],
  [
    'Chúc bạn ra đường toàn gặp đèn xanh, gọi món không bao giờ hết phần ngon nhất và sạc điện thoại không bị lỏng dây.',
    'Mùa đông lạnh rồi, nhớ giữ ấm cổ họng và giữ khoảng cách với những chuyện làm mình nhức đầu.',
  ],
];

export function buildCardParagraphs(_choices: Night24CardChoices, variantIdx = 0): readonly [string, string] {
  return CARD_TEMPLATES[((variantIdx % CARD_TEMPLATES.length) + CARD_TEMPLATES.length) % CARD_TEMPLATES.length];
}

export interface ParsedSharePayload {
  seed: number;
  snowfield: Exclude<SnowfieldBranch, null>;
  mageCorner: Exclude<MageBranch, null>;
  finale: Exclude<FinaleMethod, null>;
  pet: PetSpecies;
  recipientName: string;
  senderPs: string;
}

export function encodeShareUrl(params: {
  seed: number;
  choices: Night24CardChoices;
  pet: PetSpecies;
  recipientName: string;
  senderPs: string;
}): string {
  const q = new URLSearchParams();
  q.set('s', 'b');
  q.set('m', params.choices.mageCorner === 'magic' ? 'm' : 'k');
  q.set('f', params.choices.finale === 'mage' ? 'm' : params.choices.finale === 'barbarian' ? 'b' : 'p');
  q.set('pet', params.pet);
  q.set('seed', String(params.seed));
  const cleanTo = params.recipientName.trim().slice(0, 32);
  const cleanPs = params.senderPs.trim().slice(0, 120);
  if (cleanTo) q.set('to', cleanTo);
  if (cleanPs) q.set('ps', cleanPs);
  return `${window.location.origin}${window.location.pathname}?${q.toString()}`;
}

export function parseShareParams(search: string): ParsedSharePayload | null {
  const q = new URLSearchParams(search);
  const s = q.get('s');
  const m = q.get('m');
  const f = q.get('f');
  if (!s || !m || !f) return null;

  const snowfield: Exclude<SnowfieldBranch, null> = 'boss';
  const mageCorner: Exclude<MageBranch, null> = 'magic';
  const finale: Exclude<FinaleMethod, null> =
    f === 'm' ? 'mage' : f === 'b' ? 'barbarian' : 'pet';

  const rawPet = q.get('pet') as PetSpecies | null;
  const pet: PetSpecies = rawPet && PET_SPECIES_LIST.includes(rawPet) ? rawPet : 'fox';
  const rawSeed = parseInt(q.get('seed') ?? '', 10);
  const seed = Number.isFinite(rawSeed) && rawSeed > 0 ? rawSeed % 999999 : 2412;

  return {
    seed,
    snowfield,
    mageCorner,
    finale,
    pet,
    recipientName: (q.get('to') ?? '').slice(0, 32),
    senderPs: (q.get('ps') ?? '').slice(0, 120),
  };
}
