import type { VocabularyItem } from '@/core/domain/vocabulary';
import type { VocabularySet, VocabularySetItem } from '@/core/domain/collection';
import { normalizeAnswer } from '@/core/utils/normalize';

const NOW = new Date().toISOString();

export const STARTER_SET: VocabularySet = {
  id: 'set_ielts_starter',
  title: 'IELTS Academic Core',
  description: 'Bộ từ học thuật khởi đầu gồm 10 từ và cụm từ B2–C1 thiết yếu cho IELTS.',
  source: 'Starter Pack',
  visibility: 'private',
  is_public: false,
  created_at: NOW,
  updated_at: NOW,
  deleted_at: null,
};

function makeStarter(
  raw: Pick<
    VocabularyItem,
    | 'id'
    | 'term'
    | 'item_type'
    | 'pos'
    | 'ipa'
    | 'meanings_vi'
    | 'definition_en'
    | 'accepted_answers'
    | 'synonyms'
    | 'antonyms'
    | 'collocations'
    | 'examples'
    | 'tags'
    | 'difficulty'
  >
): VocabularyItem {
  return {
    ...raw,
    normalized_term: normalizeAnswer(raw.term),
    source_type: 'starter',
    source_title: 'IELTS Academic Core',
    ai_generated: false,
    ai_meta: {
      generated_by: 'starter',
      review_status: 'verified',
    },
    revision: 1,
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
  };
}

/**
 * Preserved verbatim from LexiFlow v1 STARTER_ITEMS.
 */
export const STARTER_ITEMS: VocabularyItem[] = [
  makeStarter({
    id: 'mitigate',
    term: 'mitigate',
    item_type: 'word',
    pos: 'verb',
    ipa: '/ˈmɪtɪɡeɪt/',
    meanings_vi: ['giảm nhẹ', 'làm dịu bớt'],
    definition_en: 'To make something harmful, unpleasant, or bad less severe or serious.',
    accepted_answers: ['mitigate'],
    synonyms: ['alleviate', 'lessen'],
    antonyms: ['aggravate'],
    collocations: ['mitigate the impact', 'mitigate risks', 'mitigate climate change'],
    examples: [
      {
        en: 'Governments must take urgent action to mitigate the effects of climate change.',
        vi: 'Chính phủ cần hành động khẩn cấp để giảm nhẹ tác động của biến đổi khí hậu.',
        blank: 'mitigate',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'environment'],
    difficulty: 3,
  }),
  makeStarter({
    id: 'ubiquitous',
    term: 'ubiquitous',
    item_type: 'word',
    pos: 'adjective',
    ipa: '/juːˈbɪkwɪtəs/',
    meanings_vi: ['phổ biến khắp nơi', 'có mặt ở mọi nơi'],
    definition_en: 'Seeming to be everywhere or in several places at the same time.',
    accepted_answers: ['ubiquitous'],
    synonyms: ['omnipresent', 'pervasive'],
    antonyms: ['rare', 'scarce'],
    collocations: ['become ubiquitous', 'ubiquitous presence', 'ubiquitous technology'],
    examples: [
      {
        en: 'Smartphones have become ubiquitous in modern urban life.',
        vi: 'Điện thoại thông minh đã trở nên phổ biến khắp nơi trong đời sống đô thị hiện đại.',
        blank: 'ubiquitous',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'technology'],
    difficulty: 4,
  }),
  makeStarter({
    id: 'relinquish',
    term: 'relinquish',
    item_type: 'word',
    pos: 'verb',
    ipa: '/rɪˈlɪŋkwɪʃ/',
    meanings_vi: ['từ bỏ', 'nhượng lại'],
    definition_en: 'To give up power, control, or a claim voluntarily or unwillingly.',
    accepted_answers: ['relinquish'],
    synonyms: ['surrender', 'renounce'],
    antonyms: ['retain', 'keep'],
    collocations: ['relinquish control', 'relinquish power', 'relinquish a claim'],
    examples: [
      {
        en: 'The founder was reluctant to relinquish control of the company.',
        vi: 'Người sáng lập miễn cưỡng từ bỏ quyền kiểm soát công ty.',
        blank: 'relinquish',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'business'],
    difficulty: 4,
  }),
  makeStarter({
    id: 'exacerbate',
    term: 'exacerbate',
    item_type: 'word',
    pos: 'verb',
    ipa: '/ɪɡˈzæsəbeɪt/',
    meanings_vi: ['làm trầm trọng thêm'],
    definition_en: 'To make a problem, bad situation, or negative feeling worse.',
    accepted_answers: ['exacerbate'],
    synonyms: ['worsen', 'aggravate'],
    antonyms: ['alleviate', 'mitigate'],
    collocations: ['exacerbate the problem', 'exacerbate inequality', 'exacerbate tensions'],
    examples: [
      {
        en: 'Rapid urbanization can exacerbate housing shortages in major cities.',
        vi: 'Đô thị hóa nhanh có thể làm trầm trọng thêm tình trạng thiếu nhà ở tại các thành phố lớn.',
        blank: 'exacerbate',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'society'],
    difficulty: 4,
  }),
  makeStarter({
    id: 'pragmatic',
    term: 'pragmatic',
    item_type: 'word',
    pos: 'adjective',
    ipa: '/præɡˈmætɪk/',
    meanings_vi: ['thực tế', 'thực dụng'],
    definition_en: 'Dealing with problems in a practical and sensible way rather than following fixed theories.',
    accepted_answers: ['pragmatic'],
    synonyms: ['practical', 'realistic'],
    antonyms: ['idealistic', 'impractical'],
    collocations: ['a pragmatic approach', 'pragmatic solution', 'pragmatic policy'],
    examples: [
      {
        en: 'Policymakers need a pragmatic approach to balance economic growth and sustainability.',
        vi: 'Các nhà hoạch định chính sách cần cách tiếp cận thực tế để cân bằng tăng trưởng kinh tế và bền vững.',
        blank: 'pragmatic',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'policy'],
    difficulty: 3,
  }),
  makeStarter({
    id: 'resilient',
    term: 'resilient',
    item_type: 'word',
    pos: 'adjective',
    ipa: '/rɪˈzɪliənt/',
    meanings_vi: ['kiên cường', 'có khả năng phục hồi nhanh'],
    definition_en: 'Able to recover quickly from difficult conditions or setbacks.',
    accepted_answers: ['resilient'],
    synonyms: ['adaptable', 'tough'],
    antonyms: ['fragile', 'vulnerable'],
    collocations: ['resilient economy', 'resilient community', 'remain resilient'],
    examples: [
      {
        en: 'Local businesses proved remarkably resilient during the economic downturn.',
        vi: 'Các doanh nghiệp địa phương tỏ ra kiên cường đáng kể trong giai đoạn suy thoái kinh tế.',
        blank: 'resilient',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'economy'],
    difficulty: 3,
  }),
  makeStarter({
    id: 'scrutinize',
    term: 'scrutinize',
    item_type: 'word',
    pos: 'verb',
    ipa: '/ˈskruːtənaɪz/',
    meanings_vi: ['xem xét kỹ lưỡng', 'săm soi'],
    definition_en: 'To examine or inspect something closely and thoroughly.',
    accepted_answers: ['scrutinize', 'scrutinise'],
    synonyms: ['examine', 'inspect'],
    antonyms: ['overlook', 'glance'],
    collocations: ['scrutinize data', 'closely scrutinize', 'scrutinize every detail'],
    examples: [
      {
        en: 'Reviewers must carefully scrutinize the methodology before publishing the study.',
        vi: 'Người phản biện phải xem xét kỹ lưỡng phương pháp nghiên cứu trước khi xuất bản.',
        blank: 'scrutinize',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'research'],
    difficulty: 4,
  }),
  makeStarter({
    id: 'bear_the_brunt_of',
    term: 'bear the brunt of',
    item_type: 'phrase',
    pos: 'idiom',
    ipa: '/beə ðə brʌnt əv/',
    meanings_vi: ['gánh chịu hậu quả nặng nề nhất của'],
    definition_en: 'To suffer the worst part of an unpleasant or harmful situation.',
    accepted_answers: ['bear the brunt of'],
    synonyms: ['suffer most from'],
    antonyms: [],
    collocations: ['bear the brunt of inflation', 'bear the brunt of cuts', 'bear the brunt of climate change'],
    examples: [
      {
        en: 'Low-income households often bear the brunt of rising energy prices.',
        vi: 'Các hộ gia đình thu nhập thấp thường gánh chịu hậu quả nặng nề nhất của giá năng lượng tăng cao.',
        blank: 'bear the brunt of',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'idiom'],
    difficulty: 4,
  }),
  makeStarter({
    id: 'bolster',
    term: 'bolster',
    item_type: 'word',
    pos: 'verb',
    ipa: '/ˈbəʊlstə(r)/',
    meanings_vi: ['củng cố', 'tăng cường'],
    definition_en: 'To support, strengthen, or encourage something.',
    accepted_answers: ['bolster'],
    synonyms: ['strengthen', 'reinforce'],
    antonyms: ['undermine', 'weaken'],
    collocations: ['bolster confidence', 'bolster the economy', 'bolster support'],
    examples: [
      {
        en: 'New infrastructure investments are expected to bolster regional trade.',
        vi: 'Các khoản đầu tư hạ tầng mới được kỳ vọng sẽ củng cố thương mại khu vực.',
        blank: 'bolster',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'economy'],
    difficulty: 3,
  }),
  makeStarter({
    id: 'conducive',
    term: 'conducive',
    item_type: 'word',
    pos: 'adjective',
    ipa: '/kənˈdjuːsɪv/',
    meanings_vi: ['có lợi cho', 'tạo điều kiện cho'],
    definition_en: 'Making a certain situation or outcome likely or possible.',
    accepted_answers: ['conducive'],
    synonyms: ['favorable', 'beneficial'],
    antonyms: ['detrimental', 'hindering'],
    collocations: ['conducive to learning', 'conducive environment', 'conducive to growth'],
    examples: [
      {
        en: 'A quiet, clutter-free workspace is highly conducive to deep concentration.',
        vi: 'Một không gian làm việc yên tĩnh, gọn gàng rất có lợi cho sự tập trung sâu.',
        blank: 'conducive',
        source: 'Starter Pack',
      },
    ],
    tags: ['IELTS', 'education'],
    difficulty: 3,
  }),
];

export const STARTER_SET_ITEMS: VocabularySetItem[] = STARTER_ITEMS.map((item, idx) => ({
  set_id: STARTER_SET.id,
  item_id: item.id,
  position: idx,
  added_at: NOW,
}));
