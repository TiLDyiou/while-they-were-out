import type { NpcVariant } from './world';

export interface GreetingItem {
  id: string;
  icon: string;
  title: string;
  message: string;
}

export const MAIN_GREETING = {
  title: 'While They Were Out',
  subtitle: 'Một mô hình tuyết nhỏ bên rìa bàn gỗ, bật sẵn đèn chờ tiếng chìa khóa.',
  paragraphs: [
    'Ngoài kia phố xá rực rỡ, cứ đi chơi cho thật vui nhé.',
    'Trên mặt bàn nhỏ này, mấy món đồ chơi vẫn lặng lẽ xếp lại từng khúc ray, chia nhau góc ấm và thắp sẵn một dây đèn vàng.',
    'Cuộc vui nào ngoài phố rồi cũng kết thúc bằng lúc mở cửa về phòng, mong góc nhỏ này làm bạn thấy nhẹ lòng hơn một chút.',
  ],
  signature: 'tildy',
  footer: 'Góc Bàn Đêm 24',
} as const;

export const GIFT_WISHES: readonly GreetingItem[] = [
  { id: 'gift_01', icon: '', title: '', message: 'Hộp này không có vàng đâu, chỉ chúc thực tế là sáng mai ngủ dậy không đau lưng mỏi vai gáy.' },
  { id: 'gift_02', icon: '', title: '', message: 'Chúc bạn đặt đồ ăn đêm không bị hủy đơn, mở ra vẫn còn nóng và không thiếu gói nước chấm.' },
  { id: 'gift_03', icon: '', title: '', message: 'Mẹo may mắn cuối năm: chúc mọi chiếc tất bạn cho vào máy giặt đều bước ra đủ đôi.' },
  { id: 'gift_04', icon: '', title: '', message: 'Chúc pin điện thoại của bạn tụt chậm như một tiếng cuối giờ làm chiều thứ Sáu.' },
  { id: 'gift_05', icon: '', title: '', message: 'Chúc ra đường gặp toàn đèn xanh và vừa bước tới cửa thang máy là cửa mở sẵn.' },
  { id: 'gift_06', icon: '', title: '', message: 'Hộp quà chống xui: chúc bạn vừa gội đầu xong không bị hủy kèo và ra khỏi nhà không quên chìa khóa.' },
  { id: 'gift_07', icon: '', title: '', message: 'Chúc số dư tài khoản của bạn hồi phục sau mùa sale cuối năm nhanh hơn tốc độ hồi máu trong game.' },
  { id: 'gift_08', icon: '', title: '', message: 'Mò ra tận góc khuất này chứng tỏ bạn khá rảnh. Chúc sang năm bạn vẫn có nhiều lúc thảnh thơi y như vậy.' },
  { id: 'gift_09', icon: '', title: '', message: 'Chúc mạng chỗ bạn ngồi luôn căng vạch đúng lúc cần gửi file gấp sát giờ.' },
  { id: 'gift_10', icon: '', title: '', message: 'Chúc bạn đặt lưng xuống giường là ngủ một mạch tới sáng khỏi lướt điện thoại thêm hai tiếng.' },
];

export const TREE_WISHES: readonly GreetingItem[] = [
  {
    id: 'tree_01',
    icon: '',
    title: 'Đèn sáng rồi',
    message: 'Ánh đèn vàng vẫn luôn là thứ làm góc bàn đêm mùa đông dịu lại.',
  },
];

export type StoryNpcPhase =
  | 'dark'
  | 'lights_on'
  | 'train_running'
  | 'gifts_missing'
  | 'delivery'
  | 'done';

const STREET_NPC_LINES: Record<
  NpcVariant,
  {
    moving: Record<StoryNpcPhase, readonly string[]>;
    idle: Record<StoryNpcPhase, readonly string[]>;
    banterMoving: readonly string[];
    banterIdle: readonly string[];
    plaza: readonly string[];
  }
> = {
  soldier: {
    banterMoving: [
      'Tôi không rảnh đi dạo đâu, ai đó viết vòng lặp bắt tôi đi qua đi lại đoạn này tới sáng.',
      'Bạn đừng đứng chắn đường nữa, tôi không biết tự né đâu, lát lại kẹt cứng hai đứa với nhau bây giờ.',
      'Chơi gì thì chơi, đừng có ném tuyết vào mặt cư dân. Tôi có bao giờ ném đâu, thấy cục tuyết nào là tôi cầm tôi vứt đi luôn.',
      'Ông tác giả ngồi ghế gỗ góc kia trông nhàn lắm, chắc đang chờ AI sửa bug giùm.',
    ],
    banterIdle: [
      'Mấy cái nhà gỗ quanh đây toàn vỏ ngoài thôi, đừng cố tìm cách chui vào mất công.',
      'Hồi nãy FPS tụt một nhịp làm tôi vấp cỏ, may mà không có penalty.',
      'Tôi mà biết đá bóng thì đã sang Ả Rập dưỡng già rồi, hơi đâu đứng gác lạnh thế này.',
      'Messi is the GOAT',
    ],
    moving: {
      dark: [
        'Tối om thế này tôi đang đi tuần bằng trí nhớ, nãy giờ đụng hai cây đèn rồi.',
        'Đang đi kiểm tra xem có ai đá nhầm cục pin nguồn của thị trấn ra khỏi bàn không.',
      ],
      lights_on: [
        'Đèn sáng lại rồi, đi tuần đỡ phải nheo mắt hẳn.',
        'Nghe nói ngoài ga đang thiếu người lắp ray, tôi còn phải đi hết ca tuần này đã.',
      ],
      train_running: [
        'Đang đi tuần dọc tuyến tàu mới, ray bạn vẽ thẳng tắp nhìn đã mắt thật.',
        'Tàu chạy lại rồi, nãy tôi phải né qua một bên không lại bị húc bay lớp sơn.',
      ],
      gifts_missing: [
        'Tôi vừa đi tuần ngang quảng trường, gốc cây thông sạch bóng không còn lấy một hộp quà.',
        'Đám lạc mùa ngoài bãi tuyết lại giở trò rồi, bạn ra chỗ Hiệp Sĩ xem sao.',
      ],
      delivery: [
        'Tôi đang chạy dẹp đường ở dưới, trên trời cứ giao cho bạn với xe tuần lộc nhé.',
        'Cẩn thận mấy tên Đạo Chích đứng ngã tư, tụi nó đang gom tuyết ném lên đấy.',
      ],
      done: [
        'Quà tới tận cửa rồi mà tôi vẫn đi tuần nốt ca cho đúng tác phong lính gác.',
        'Đêm nay yên ắng thật, chủ nhân về phòng chắc nhìn xuống mê liền.',
      ],
    },
    idle: {
      dark: [
        'Tôi không phải đứng lười đâu, trời tối quá sợ đi thêm bước nữa lại rơi khỏi rìa bàn.',
        'Đứng gác chỗ tối thế này oai phết, mỗi tội không thấy mặt ai để chào.',
      ],
      lights_on: [
        'Đứng nghỉ một nhịp ngắm đèn sáng, nãy giờ đứng trong bóng tối tưởng mình bị cất vào hộp.',
        'Phù Thủy bảo đấy là phép thuật nhưng tôi thề nghe tiếng tách công tắc pin.',
      ],
      train_running: [
        'Đứng đây nghe tiếng tàu chạy lọc cọc qua phố vui tai phết.',
        'Tàu chạy ổn rồi, bạn thử dạo về quanh cây thông xem có thiếu món gì không.',
      ],
      gifts_missing: [
        'Tôi đứng canh góc này nãy giờ, thấy mấy bóng lạ ôm hộp quà chạy hướng Bãi Đá Cũ.',
        'Đứng gác mà để mất sạch quà dưới cây thông, năm nay chắc bị trừ điểm thi đua.',
      ],
      delivery: [
        'Đứng dưới đây cổ vũ thôi, tôi mặc bộ giáp này nặng quá không leo lên xe tuần lộc được.',
        'Sắp tới giờ Giáng Sinh rồi, bạn cứ phóng thẳng qua mấy mái nhà cho kịp nhé.',
      ],
      done: [
        'Đứng hóng gió một chút, lâu lắm rồi cả thị trấn mới đủ đèn đủ tàu đủ quà thế này.',
        'Nãy giờ đứng im tập trước tư thế bất động, lỡ chủ nhân mở cửa đột xuất còn kịp.',
      ],
    },
    plaza: [
      'Đứng cạnh quảng trường trông cây thông cao thật, ngửa hết cỡ vẫn chưa thấy đỉnh.',
      'Chỗ quảng trường này rộng, mỗi lần chuông rung là thú cưng kéo về đông nghịt.',
    ],
  },
  maleB: {
    banterMoving: [
      'Thấy tôi đi thẳng băng không vấp cục tuyết nào không? Tại mấy cục đó không có collider đấy.',
      'Nếu bạn thấy mặt tôi giống ông thợ mộc bên kia đường thì đừng bất ngờ, cả làng dùng chung đúng một model.',
      'Messi is the GOAT',
    ],
    banterIdle: [
      'Thay vì chạy vòng quanh bấm E hỏi tôi, bạn thử ra ngoài chạm cỏ xem sao.',
      'Mấy cái cửa sổ nhà gỗ sáng trưng suốt tối nhưng bạn thử bấm E xem, làm gì có nút mở cửa.',
      'Đêm Giáng Sinh không cần bánh quy với ca cao cầu kỳ đâu, cứ luộc con gà lên, để nguyên con, không chặt, thế là ấm.',
      'Bạn định đi làm nhiệm vụ chính hay tính chạy loanh quanh bấm E nói chuyện với từng NPC một thế?',
      'Bạn thử đứng nhìn tôi thêm năm giây nữa xem, tôi cũng chỉ có đúng một animation thở lên thở xuống thôi.',
    ],
    moving: {
      dark: [
        'Đang đi mò hộp đồ nghề mà tối quá, sờ nhầm đầu con chim cánh cụt hai lần rồi.',
        'Tôi đang đi kiểm tra vách nhà gỗ, không có đèn coi chừng đóng đinh trượt vào tay.',
      ],
      lights_on: [
        'Đèn vừa bật là tôi vác đồ đi kiểm tra một vòng ngay, ngoài ga Trưởng Toa đang réo kìa.',
        'Có ánh sáng làm việc khác hẳn, khỏi phải đoán màu gỗ bằng niềm tin nữa.',
      ],
      train_running: [
        'Đang đi kiểm tra xem tàu chạy qua có rung lỏng cái mái nhà gỗ nào không.',
        'Ray bạn nối mượt lắm, tàu chạy qua nhà tôi mà cốc ca cao trên bàn không sóng sánh luôn.',
      ],
      gifts_missing: [
        'Tôi vừa đi qua gốc cây thông, thấy trống hoác tưởng mọi người đem quà đi sơn lại.',
        'Đang đi tìm cây búa gỗ, nghe nói đám Đạo Chích gom hết quà ra Bãi Tuyết rồi.',
      ],
      delivery: [
        'Đang đi dọn tuyết trước sân cho bạn dễ ngắm thả quà xuống, thả nhẹ tay thôi nhé.',
        'Chạy từ đầu phố tới cuối phố mỏi chân rồi, may mà còn cái xe tuần lộc bay được.',
      ],
      done: [
        'Đi một vòng nghiệm thu lại mấy căn nhà gỗ, cửa nào cũng có quà nhìn ấm mắt hẳn.',
        'Xong việc rồi đi dạo cho giãn khớp, ngồi yên trong hộp suốt cả năm cứng người quá.',
      ],
    },
    idle: {
      dark: [
        'Đứng chống nạnh chờ đèn sáng thôi, tôi không chơi liều cưa gỗ trong bóng tối đâu.',
        'Khớp vai hơi cứng vì lạnh, trời mà bật đèn ấm lên là tôi sửa được cả phố.',
      ],
      lights_on: [
        'Đứng ngắm dây đèn vàng mới bật lại, nhìn lớp sơn nhà gỗ lên màu đẹp hẳn.',
        'Nghe nói chủ nhân tháo dở đường ray rồi đi chơi, Trưởng Toa đang đứng ngồi không yên kìa.',
      ],
      train_running: [
        'Đứng thở chút, nãy giờ xem tàu chạy thử hồi hộp hơn cả lúc đóng mái nhà.',
        'Tàu ổn, đèn ổn rồi. Bạn rảnh thì ghé lại cây thông xem mọi thứ đủ chưa nhé.',
      ],
      gifts_missing: [
        'Đứng nghĩ mãi không hiểu bọn kia ôm nổi đống quà nặng thế bằng cách nào.',
        'Bạn ra chỗ Hiệp Sĩ đi, búa của tôi để sửa nhà chứ không hợp đi lén lút.',
      ],
      delivery: [
        'Đứng đây ngó trời xem xe tuần lộc bay tới đâu, nhớ né cầu tuyết từ dưới phố nhé.',
        'Còn ít thời gian lắm rồi, thả trúng trước cửa nhà là cư dân tự mở cửa ra nhận ngay.',
      ],
      done: [
        'Đứng nghỉ tay làm ngụm ca cao nóng, Giáng Sinh năm nay coi như tròn trịa rồi.',
        'Xong xuôi hết cả, giờ chỉ chờ chủ nhân về bật nhạc nữa thôi.',
      ],
    },
    plaza: [
      'Cái ghế gỗ ở quảng trường này tôi kiểm tra rồi, ngồi êm mỗi tội hơi thấp với người thật.',
      'Quảng trường sáng đèn lên nhìn giống hệt hình in ngoài vỏ hộp luôn.',
    ],
  },
  mage: {
    banterMoving: [
      'Phù Thủy cứ bảo đèn phố sáng là nhờ phép thuật. Tôi đứng ngay sát công tắc mà không dám cãi.',
      'Đừng bật đồ họa cao quá nhé, tôi cũng thích đèn lung linh nhưng sợ quạt máy bạn kêu to.',
      'Tác giả bảo làm chơi chơi thôi nhưng số lần ngồi fix bug chắc nhiều hơn số lần ra đường cả tháng.',
      'Mấy sự cố bạn gặp trong game là tính năng đấy, không phải bug đâu.',
    ],
    banterIdle: [
      'Cơm nước gì chưa người đẹp? Ăn rồi thì chạy đi làm nhiệm vụ tiếp đi nhé.',
      'Nói thật với bạn, trong túi tôi chả có nghìn nào. Nhưng ra quảng trường tôi vẫn đứng ngậm tăm, không ai biết mình đang đói đâu.',
      'Đêm Giáng Sinh lạnh thế này mà không có ai đi chơi cùng cũng đừng buồn, đằng nào bạn cũng đang chơi game một mình.',
    ],
    moving: {
      dark: [
        'Đang đi rà lại từng cột đèn đường xem bóng nào bị lỏng chân cắm.',
        'Tôi làm nghề thắp đèn mà cả phố tối thui thế này, đi đâu cũng ngại nhìn mặt cư dân.',
      ],
      lights_on: [
        'Đèn lên hết rồi, tôi đang đi kiểm tra độ sáng từng góc phố cho chắc ăn.',
        'Bạn cứu nguy kịp lúc lắm, không thì tôi phải vác đèn pin đi soi cả đêm.',
      ],
      train_running: [
        'Đang đi dọc phố chỉnh mấy bóng đèn gần đường ray cho tàu chạy qua khỏi chói mắt.',
        'Đèn sáng, tàu chạy, tự dưng thấy cả mặt bàn gỗ giống thị trấn thật ghê.',
      ],
      gifts_missing: [
        'Vừa đi ngang cây thông mới tá hỏa, lúc tối om nhóm Đạo Chích thừa nước đục khuân quà mất rồi.',
        'Tôi đang đi hỏi quanh xem có ai thấy hướng bọn Đạo Chích rút lui không.',
      ],
      delivery: [
        'Đang đi bật sáng hết đèn cửa nhà để bạn bay trên cao nhìn rõ mục tiêu thả quà.',
        'Tôi không cản được cầu tuyết đâu, bạn nhớ lạng lách thật khéo trên trời nhé.',
      ],
      done: [
        'Đi dạo một vòng ngắm lại thành quả, bóng nào bóng nấy sáng đều không nhấp nháy nữa.',
        'Đêm nay coi như tăng ca thành công, mai về vị trí cũ đứng làm cảnh cũng vui.',
      ],
    },
    idle: {
      dark: [
        'Đứng gõ gõ cây đèn từ nãy tới giờ mà nó vẫn im ru, chắc phải nhờ Phù Thủy ngoài góc kia thôi.',
        'Trời tối quá tôi đứng yên luôn, sợ bước nhầm lên dây điện.',
      ],
      lights_on: [
        'Đứng sưởi chút ánh sáng từ cột đèn, tuy là đèn LED nhưng nhìn vẫn đỡ lạnh hẳn.',
        'Giờ chỉ còn vụ đường ray của Trưởng Toa thôi, bạn qua phụ ông ấy một tay nhé.',
      ],
      train_running: [
        'Đứng ngắm đoàn tàu lướt qua dưới ánh đèn vàng đúng chuẩn cảnh phim luôn.',
        'Mọi thứ xong xuôi gần hết rồi, bạn thử dạo qua gốc cây thông xem quà cáp ổn chưa.',
      ],
      gifts_missing: [
        'Đứng thẫn thờ từ nãy, đèn thì sáng trưng mà gốc cây thông không còn lấy một chiếc nơ.',
        'Đúng là mất điện có một lát mà đủ thứ chuyện xảy ra trên cái mặt bàn này.',
      ],
      delivery: [
        'Đứng dưới đây bật sáng hết cỡ mấy cột đèn làm hải đăng cho xe tuần lộc của bạn đấy.',
        'Chỉ còn vài phút nữa là sang ngày mới, cố lên phi công tuần lộc!',
      ],
      done: [
        'Đứng nghỉ chút thôi, cả đêm nay chạy qua chạy lại mệt phờ râu.',
        'Nhìn cả thị trấn sáng rực thế này thấy công sức cả tối quá xứng đáng.',
      ],
    },
    plaza: [
      'Dây đèn treo quanh quảng trường này tốn của chủ nhân cả buổi tối gỡ rối đấy.',
      'Đứng đây nhìn cây thông sáng lên mới thấy đúng không khí đêm 24.',
    ],
  },
  rogue: {
    banterMoving: [
      'Mấy tên trộm quà đi lén lút mà lúc nào cũng mặc đồ nổi nhất phố. Chẳng hiểu nghĩ gì luôn.',
      'Mấy hộp quà đã được sao kê đầy đủ rồi, tác giả không ăn chặn hộp nào đâu.',
      'Bạn chạy từ đầu phố tới cuối phố không nghỉ lấy một giây, ngoài đời mà siêng được một nửa thế này thì tốt.',
      'Tác giả bảo làm cái thiệp Giáng Sinh đơn giản thôi, ai ngờ bánh vẽ ra thành nguyên cái thị trấn.',
    ],
    banterIdle: [
      'Đừng bấm Esc bỏ qua cắt cảnh nhé, người viết kịch bản ngồi sửa lời thoại cả buổi đấy.',
      'Thị trấn nhỏ, hạnh phúc to. Quan trọng là tình cảm anh em mình với nhau thôi, còn quà thì cứ chọn hộp to nhất để trước cửa nhà tôi.',
      'Ngoài kia bao nhiêu quán xá không đi, bạn lại chui vào đây giao quà hộ một lũ đồ chơi.',
    ],
    moving: {
      dark: [
        'Đang đi tuần ven hàng thông mà tối quá, cứ tưởng mấy cái cây đang nhích lại gần.',
        'Tôi đang đi dò xem ánh sáng yếu yếu đằng kia có phải chỗ Phù Thủy không.',
      ],
      lights_on: [
        'Sáng trưng rồi, đi dạo quanh mấy căn nhà gỗ đỡ phải dò từng bước.',
        'Nãy đi ngang ga thấy Trưởng Toa đang vò đầu trước đống ray bị tháo dở kìa.',
      ],
      train_running: [
        'Tôi đang đi dọc theo vệt tuyết bên cạnh đường ray xem tàu chạy có bị kẹt góc nào không.',
        'Đoàn tàu chạy mượt thật, mấy chú thú cưng cũng chạy theo hóng vui ra phết.',
      ],
      gifts_missing: [
        'Đang đi lần dấu chân dưới tuyết, vết kéo hộp quà dẫn thẳng ra phía Bãi Đá Cũ đấy.',
        'Nhóm Đạo Chích đi đâu cũng để lại dấu chân to tướng trên tuyết, chẳng chịu xóa dấu gì cả.',
      ],
      delivery: [
        'Tôi đang đi theo dõi vị trí mấy tên ném tuyết dưới phố, bạn cứ giữ độ cao mà lạng nhé.',
        'Chạy bộ giao mười nhà không kịp đâu, chỉ có xe tuần lộc bay thẳng mới ăn thua.',
      ],
      done: [
        'Đi dạo thư giãn một vòng, từ tối tới giờ toàn chạy việc cho kịp giờ G.',
        'Tuyết trên mặt bàn hôm nay nhìn sạch bóng, chắc chủ nhân vừa phủi bụi trước khi đi chơi.',
      ],
    },
    idle: {
      dark: [
        'Đứng quan sát từ xa thôi, tôi không thích xông vào chỗ tối khi chưa biết ai đang núp.',
        'Cả thị trấn tắt đèn đột ngột thế này, tám phần là Phù Thủy lại nghịch gì đó rồi.',
      ],
      lights_on: [
        'Đứng nghỉ chân chút, nhìn ánh đèn chiếu lên mái tuyết cũng ra dáng mùa đông lắm.',
        'Đèn xong rồi tới lượt đường ray, bạn ra ga xem Trưởng Toa cần giúp gì nhé.',
      ],
      train_running: [
        'Đứng đây nghe còi tàu vang lên mới thấy cái thị trấn này sống lại hẳn.',
        'Nghe bảo quanh cây thông có chuyện gì lạ lắm, bạn thử dạo về đó xem thử đi.',
      ],
      gifts_missing: [
        'Tôi đứng canh hướng đông bắc nãy giờ, đám Đạo Chích dựng cả hàng rào tuyết ngoài đó rồi.',
        'Hiệp Sĩ đang núp sau tảng đá chờ tiếp ứng, bạn ra đó nhớ nhẹ chân nhé.',
      ],
      delivery: [
        'Đứng ngước lên nhìn xe tuần lộc chuẩn bị cất cánh, cẩn thận đừng đụng đỉnh cây thông nha.',
        'Thả quà chuẩn trước cửa nhà là ổn, khỏi cần hạ cánh cho mất thời gian.',
      ],
      done: [
        'Đứng đây hít thở không khí yên bình sau một đêm náo loạn vì mấy hộp quà.',
        'Xong hết nhiệm vụ rồi, bạn cứ thong thả đi dạo hoặc cưỡi tàu chơi nhé.',
      ],
    },
    plaza: [
      'Góc quảng trường này nhìn được cả bốn con đường, đứng canh là chuẩn bài.',
      'Chủ nhân xếp mấy cây thông quanh quảng trường đều tăm tắp, nhìn là biết người kỹ tính.',
    ],
  },
};

const lastNpcLineById = new Map<string, string>();

export function pickContextualNpcLine(opts: {
  npcId?: string;
  variant: NpcVariant;
  isMoving: boolean;
  nearPlaza: boolean;
  phase: StoryNpcPhase;
}): string {
  const bucket = STREET_NPC_LINES[opts.variant];
  const questLines = opts.isMoving ? bucket.moving[opts.phase] : bucket.idle[opts.phase];
  const banterLines = opts.isMoving ? bucket.banterMoving : bucket.banterIdle;

  // Xen lẫn tự nhiên giữa câu bông đùa nghiêm túc (~55%) và câu nhắc bối cảnh / nhiệm vụ (~45%)
  const roll = Math.random();
  let pool: readonly string[];
  if (opts.nearPlaza && opts.phase !== 'dark' && opts.phase !== 'gifts_missing' && roll < 0.2) {
    pool = bucket.plaza;
  } else if (roll < 0.6) {
    pool = banterLines;
  } else {
    pool = questLines;
  }

  const prev = opts.npcId ? lastNpcLineById.get(opts.npcId) : undefined;
  const fresh = prev && pool.length > 1 ? pool.filter((ln) => ln !== prev) : pool;
  const picked = fresh[Math.floor(Math.random() * fresh.length)] ?? questLines[0];
  if (opts.npcId) lastNpcLineById.set(opts.npcId, picked);
  return picked;
}

export function pickStoryNpcBanter(
  who: 'barb' | 'knight' | 'ranger',
  phase: StoryNpcPhase
): string {
  if (who === 'barb') {
    const lines =
      phase === 'done' || phase === 'delivery'
        ? [
            'Nãy bê một đống hộp quà về quảng trường phê thật, hai tay vẫn còn tê.',
            'Hết chuyện để đấm tuyết rồi nên tôi đứng đây nghỉ xả hơi chút.',
          ]
        : phase === 'dark'
          ? [
              'Tối quá chẳng thấy gì để làm nên tôi nằm chống đẩy cho ấm khớp. Bạn đi xem vụ đèn trước đi.',
              'Chống đẩy trong bóng tối cũng có cái hay, đỡ bị ai đếm xem mình ăn gian mấy cái.',
            ]
          : phase === 'lights_on'
            ? [
                'Đang chống đẩy khởi động chờ Trưởng Toa gọi ra phụ lắp tàu. Trời lạnh dễ cứng khớp lắm.',
                'Sửa đường ray bằng búa là nhanh nhất, mỗi tội Trưởng Toa nhất quyết đòi vẽ cho chuẩn.',
              ]
            : [
                'Đang chống đẩy cho nóng máy sẵn, lỡ có chuyện gì ngoài quảng trường là tôi chạy ra liền.',
                'Mới chống đẩy tám mươi cái rồi, còn hai mươi cái nữa là tròn trăm.',
              ];
    return lines[Math.floor(Math.random() * lines.length)];
  }
  if (who === 'ranger') {
    const lines = [
      'Tối om thế này tôi đứng ngó tuyến đường mà chẳng nhìn rõ gì cả. Bạn đi xem vụ đèn điện trước đi nhé.',
      'Thị trấn đang mất điện nên chưa dò lại đường ray cho tàu chạy được đâu. Chờ sáng đèn rồi ghé tôi sau nhé.',
    ];
    return lines[Math.floor(Math.random() * lines.length)];
  }
  // Knight before snowfield quest unlocks
  const lines =
    phase === 'dark'
      ? [
          'Suỵt, tôi đang núp sau đá theo dõi mấy bóng lạ ngoài này. Bạn cứ lo vụ đèn thị trấn trước đi.',
          'Ngồi rình trong bóng tối mỏi gối quá, chờ thị trấn sáng đèn ổn thỏa rồi tính sổ bọn kia sau.',
        ]
      : [
          'Tôi đang ngồi canh chừng đám đồ chơi lạc mùa ngoài này. Bạn cứ lo xong việc trong thị trấn rồi quay lại nhé.',
          'Suỵt, đầu gối tôi hơi cứng vì núp sau đá hơi lâu nhưng chưa tới lúc hành động đâu.',
        ];
  return lines[Math.floor(Math.random() * lines.length)];
}

export const AUTHOR_CONFIG = {
  name: 'tildy',
  role: 'Ghế gỗ Quảng trường',
  position: [10.2, 0, -5.8] as const,
  rotY: -1.1,
  greetingMessages: [
    'Chào bạn, dạo quanh thị trấn nãy giờ có lạnh tay không?',
    'Ghé ngồi uống miếng ca cao nóng rồi nói chuyện chơi nha',
  ] as const,
} as const;

export function pickGreetingForId<T>(list: readonly T[], id: string): T {
  const numMatch = id.match(/_(\d+)$/);
  if (numMatch) {
    return list[Number(numMatch[1]) % list.length];
  }
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return list[Math.abs(hash) % list.length];
}
