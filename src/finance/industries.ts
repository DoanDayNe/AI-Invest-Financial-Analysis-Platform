/**
 * Industry profiles that give the LLM the business context it needs before it comments on a
 * Vietnamese company's statements: how the business makes money, which VAS lines and ratios
 * matter most, what looks alarming but is normal for the sector, and what a lender looks at.
 *
 * These are qualitative analyst-practice notes, not data: they hold NO numeric thresholds and
 * NO industry averages (design rule 5: industry figures come only from sourced benchmarks in
 * benchmarks.ts, peers.ts and nso.ts). Groups follow the ICB-style sectors used on HOSE/HNX,
 * each mapped to the closest VSIC row of the official benchmark (nso.ts) for the analysis prompt.
 *
 * Banks, securities firms and insurers report on different forms (Circular 49/2014 for credit
 * institutions, Circular 334/2016 for securities companies, Circular 232/2012 for insurers),
 * so their line codes do not match the Circular 200/202 engine. They are listed as unsupported.
 */

export type IndustryKey =
  | 'utilities_power_gas_water'
  | 'oil_gas'
  | 'steel_metals'
  | 'chemicals_fertilizers'
  | 'construction_materials'
  | 'construction_engineering'
  | 'real_estate'
  | 'retail'
  | 'food_beverage'
  | 'technology'
  | 'transport_logistics'
  | 'agriculture_seafood'
  | 'pharma_healthcare'
  | 'textiles_apparel'
  | 'industrial_manufacturing'
  | 'financial_unsupported'
  | 'other';

export interface IndustryProfile {
  key: IndustryKey;
  label: string;
  /** Closest row name in benchmarks/nso-2026.json (VSIC section), or null. */
  nsoSector: string | null;
  /** How the business earns cash, in one or two sentences. */
  businessModel: string;
  /** What is normal for the sector and must not be read as a red flag on its own. */
  normalTraits: string[];
  /** Ratio / score ids (ratios.ts, scores.ts) and VAS lines that carry the story. */
  focus: string[];
  /** Sector-specific risks to test against the numbers and the notes. */
  risks: string[];
  /** What a corporate lender looks at for this sector. */
  creditLens: string[];
  /** Notes to the statements (thuyết minh) worth reading first. */
  notesToRead: string[];
  /** True when the engine's Circular 200/202 codes do not fit the sector's report form. */
  unsupported?: boolean;
}

export const INDUSTRIES: IndustryProfile[] = [
  {
    key: 'utilities_power_gas_water',
    label: 'Tiện ích: điện, khí, nước',
    nsoSector: 'Sản xuất và phân phối điện',
    businessModel:
      'Sở hữu tài sản hạ tầng dài hạn (nhà máy điện, đường ống, kho cảng, nhà máy nước) và bán sản lượng theo hợp đồng dài hạn hoặc giá có quy định; doanh thu gắn với sản lượng và giá đầu vào (giá dầu, giá khí, thủy văn).',
    normalTraits: [
      'Tài sản cố định và tài sản dở dang dài hạn (BS 240, trong đó XDCB dở dang là BS 242) chiếm tỷ trọng lớn; vòng quay tổng tài sản thấp là bình thường.',
      'Khấu hao lớn nên EBITDA cao hơn nhiều so với lợi nhuận; CFO/LNST thường lớn hơn 1.',
      'Vay dài hạn theo dự án là cấu trúc vốn thường gặp; đòn bẩy cao hơn doanh nghiệp thương mại chưa hẳn là xấu nếu dòng tiền ổn định.',
      'Phải thu từ khách hàng lớn do Nhà nước chi phối (ví dụ EVN, các nhà máy điện) có thể kéo dài số ngày thu tiền.',
    ],
    focus: ['net_debt_to_ebitda', 'interest_coverage', 'dscr', 'cfo_to_net_income', 'ebitda', 'dso', 'CF 21 (chi mua sắm, xây dựng TSCĐ)', 'BS 242 (XDCB dở dang)'],
    risks: [
      'Biến động giá đầu vào/đầu ra theo giá dầu hoặc cơ chế giá điều tiết; thủy văn với thủy điện.',
      'Rủi ro tập trung khách hàng và khoản phải thu khó đòi từ khách hàng Nhà nước.',
      'Dự án đầu tư lớn chậm tiến độ (XDCB dở dang tăng nhưng chưa tạo doanh thu).',
      'Rủi ro tỷ giá với khoản vay hoặc hợp đồng mua bán bằng ngoại tệ.',
    ],
    creditLens: [
      'Nguồn trả nợ là dòng tiền dự án; xem DSCR, Nợ vay ròng/EBITDA, lịch đáo hạn nợ vay và thời gian còn lại của hợp đồng bán hàng.',
      'Tài sản bảo đảm thường là chính tài sản hình thành từ dự án và quyền đòi nợ theo hợp đồng.',
    ],
    notesToRead: ['Chi phí XDCB dở dang theo dự án', 'Vay và nợ thuê tài chính (lãi suất, kỳ hạn, tài sản đảm bảo)', 'Giao dịch với bên liên quan (công ty mẹ, đơn vị cùng tập đoàn)', 'Cam kết vốn và hợp đồng mua bán dài hạn'],
  },
  {
    key: 'oil_gas',
    label: 'Dầu khí (khai thác, dịch vụ, lọc hóa dầu, phân phối xăng dầu)',
    nsoSector: 'Khai khoáng',
    businessModel:
      'Doanh thu và biên lợi nhuận chịu ảnh hưởng trực tiếp của giá dầu thế giới; doanh nghiệp dịch vụ dầu khí phụ thuộc vào khối lượng hợp đồng từ các chủ mỏ; phân phối xăng dầu có biên mỏng, vòng quay cao.',
    normalTraits: [
      'Lợi nhuận biến động mạnh theo chu kỳ giá dầu; so sánh hai năm liền kề có thể gây hiểu lầm về xu hướng.',
      'Có thể có lãi/lỗ tồn kho do giá dầu thay đổi giữa lúc mua và lúc bán.',
      'Doanh nghiệp phân phối xăng dầu có biên gộp thấp nhưng vòng quay tài sản cao.',
    ],
    focus: ['gross_margin', 'dio', 'cfo_to_net_income', 'net_debt_to_ebitda', 'interest_coverage', 'BS 140 (hàng tồn kho)'],
    risks: [
      'Giá dầu và chênh lệch giá sản phẩm (crack spread) với lọc dầu.',
      'Dự phòng giảm giá hàng tồn kho, chi phí thu dọn mỏ, nghĩa vụ môi trường.',
      'Tập trung khách hàng là các đơn vị trong tập đoàn.',
    ],
    creditLens: [
      'Nhu cầu vốn lưu động biến động theo giá dầu; xem hạn mức vay ngắn hạn so với hàng tồn kho và phải thu.',
      'Với dịch vụ dầu khí: lượng hợp đồng tồn đọng (backlog) và khả năng thu tiền từ chủ đầu tư.',
    ],
    notesToRead: ['Hàng tồn kho và dự phòng giảm giá', 'Dự phòng phải trả', 'Giao dịch với bên liên quan trong tập đoàn', 'Nợ tiềm tàng và cam kết'],
  },
  {
    key: 'steel_metals',
    label: 'Thép và kim loại',
    nsoSector: 'Công nghiệp chế biến, chế tạo',
    businessModel:
      'Sản xuất thép từ quặng/than (lò cao) hoặc phế liệu (lò điện), bán cho xây dựng và xuất khẩu; lợi nhuận phụ thuộc chênh lệch giữa giá thép và giá nguyên liệu, có tính chu kỳ cao.',
    normalTraits: [
      'Hàng tồn kho lớn (nguyên liệu dự trữ vài tháng) nên số ngày tồn kho cao là đặc thù.',
      'Vay ngắn hạn lớn để tài trợ vốn lưu động (nhập quặng, than).',
      'Biên lợi nhuận dao động mạnh theo chu kỳ giá thép.',
    ],
    focus: ['dio', 'ccc', 'gross_margin', 'current_ratio', 'debt_to_equity', 'interest_coverage', 'cfo_to_net_income', 'BS 140', 'BS 320'],
    risks: [
      'Giảm giá thép khi đang tồn kho nguyên liệu giá cao (rủi ro dự phòng giảm giá tồn kho).',
      'Biện pháp phòng vệ thương mại ở thị trường xuất khẩu.',
      'Dự án mở rộng công suất lớn làm tăng nợ vay và XDCB dở dang.',
    ],
    creditLens: [
      'Đối chiếu vay ngắn hạn với hàng tồn kho và phải thu (tài trợ vốn lưu động có tự thanh toán không).',
      'Tài sản bảo đảm thường là hàng tồn kho luân chuyển và máy móc thiết bị.',
    ],
    notesToRead: ['Hàng tồn kho và dự phòng', 'Vay ngắn hạn và dài hạn', 'XDCB dở dang theo dự án', 'Tài sản thế chấp'],
  },
  {
    key: 'chemicals_fertilizers',
    label: 'Hóa chất và phân bón',
    nsoSector: 'Công nghiệp chế biến, chế tạo',
    businessModel:
      'Sản xuất hóa chất cơ bản, phốt pho, phân bón; giá bán theo giá hàng hóa thế giới, chi phí phụ thuộc nguyên liệu (quặng, khí, than) và năng lượng.',
    normalTraits: [
      'Biên lợi nhuận và dòng tiền mang tính chu kỳ theo giá hàng hóa.',
      'Doanh nghiệp đầu ngành có thể nắm giữ nhiều tiền gửi ngân hàng (BS 110, 120) và thu nhập tài chính đáng kể.',
      'Tính mùa vụ trong bán phân bón làm hàng tồn kho cuối kỳ thay đổi.',
    ],
    focus: ['gross_margin', 'roe', 'cash_ratio', 'dio', 'cfo_to_net_income', 'IS 21 (doanh thu tài chính)'],
    risks: ['Giá hàng hóa thế giới giảm', 'Chính sách thuế xuất khẩu, thuế GTGT với phân bón', 'Quy định môi trường và chi phí xử lý chất thải', 'Dự án mới vốn lớn'],
    creditLens: ['Doanh nghiệp nhiều tiền ròng ít cần vay; với doanh nghiệp vay nhiều, xem khả năng trả lãi khi giá hàng hóa giảm.'],
    notesToRead: ['Tiền và đầu tư nắm giữ đến ngày đáo hạn', 'Hàng tồn kho', 'Chi phí XDCB dở dang', 'Dự phòng phải trả (môi trường)'],
  },
  {
    key: 'construction_materials',
    label: 'Vật liệu xây dựng (xi măng, đá, gạch, ống nhựa)',
    nsoSector: 'Công nghiệp chế biến, chế tạo',
    businessModel: 'Bán vật liệu cho xây dựng dân dụng và hạ tầng; nhu cầu theo chu kỳ bất động sản và đầu tư công; chi phí năng lượng và vận chuyển chiếm tỷ trọng lớn.',
    normalTraits: ['Tài sản cố định lớn với xi măng; khấu hao lớn.', 'Bán hàng qua đại lý có chính sách tín dụng thương mại.'],
    focus: ['gross_margin', 'dso', 'interest_coverage', 'net_debt_to_ebitda', 'asset_turnover'],
    risks: ['Dư cung trong ngành', 'Giá than, điện tăng', 'Nợ khó đòi từ nhà thầu, đại lý'],
    creditLens: ['Xem DSO và dự phòng phải thu khó đòi; khả năng trả nợ khi công suất sử dụng thấp.'],
    notesToRead: ['Phải thu và dự phòng phải thu khó đòi', 'Vay và tài sản đảm bảo', 'Tài sản cố định'],
  },
  {
    key: 'construction_engineering',
    label: 'Xây dựng và xây lắp',
    nsoSector: 'Xây dựng',
    businessModel: 'Nhận thầu thi công theo hợp đồng; doanh thu ghi nhận theo tiến độ, tiền thu theo nghiệm thu; vốn lưu động lớn và phụ thuộc vào khả năng thanh toán của chủ đầu tư.',
    normalTraits: [
      'Phải thu khách hàng, phải thu theo tiến độ hợp đồng xây dựng (BS 134) và chi phí sản xuất kinh doanh dở dang trong hàng tồn kho lớn.',
      'Người mua trả tiền trước (BS 312) là nguồn vốn quan trọng.',
      'Biên lợi nhuận mỏng.',
    ],
    focus: ['dso', 'dio', 'ccc', 'cfo_to_net_income', 'current_ratio', 'interest_coverage', 'BS 131', 'BS 134', 'BS 312'],
    risks: [
      'Chủ đầu tư chậm thanh toán hoặc mất khả năng thanh toán (đặc biệt chủ đầu tư bất động sản).',
      'Lợi nhuận ghi nhận theo tiến độ nhưng tiền chưa về: CFO âm kéo dài là cảnh báo.',
      'Bảo lãnh thực hiện hợp đồng, bảo lãnh tạm ứng do ngân hàng phát hành.',
    ],
    creditLens: [
      'Ngân hàng thường cấp hạn mức vốn lưu động và bảo lãnh theo từng hợp đồng; xem giá trị hợp đồng còn lại và năng lực thanh toán của chủ đầu tư.',
      'Tài sản bảo đảm thường là quyền đòi nợ từ hợp đồng thi công.',
    ],
    notesToRead: ['Phải thu khách hàng theo đối tượng và tuổi nợ', 'Chi phí SXKD dở dang theo công trình', 'Dự phòng phải thu khó đòi', 'Bảo lãnh và nợ tiềm tàng'],
  },
  {
    key: 'real_estate',
    label: 'Bất động sản (phát triển dự án, khu công nghiệp)',
    nsoSector: 'Hoạt động kinh doanh bất động sản',
    businessModel:
      'Mua quỹ đất, phát triển dự án và bán sản phẩm; doanh thu chỉ được ghi nhận khi bàn giao nên lợi nhuận dồn vào một số năm; khu công nghiệp cho thuê đất thường nhận tiền trước nhiều năm.',
    normalTraits: [
      'Hàng tồn kho (BS 140) và chi phí SXKD dở dang dài hạn (BS 241) chủ yếu là bất động sản dở dang, vòng quay tồn kho rất chậm là đặc thù.',
      'Người mua trả tiền trước (BS 312) và doanh thu chưa thực hiện (BS 318, 336) lớn là dấu hiệu doanh số đã bán nhưng chưa bàn giao, không phải nợ vay.',
      'Doanh thu và lợi nhuận biến động mạnh giữa các năm theo tiến độ bàn giao.',
    ],
    focus: ['cfo_to_net_income', 'debt_to_equity', 'interest_coverage', 'current_ratio', 'BS 140', 'BS 312', 'BS 136/216 (phải thu khác)', 'BS 132 (trả trước cho người bán)'],
    risks: [
      'Phải thu khác, trả trước cho người bán, đặt cọc lớn với bên liên quan: kênh chuyển tiền ra ngoài thường gặp.',
      'Pháp lý dự án (giấy phép, tiền sử dụng đất) làm dự án đóng băng.',
      'Trái phiếu doanh nghiệp đến hạn, lãi vay được vốn hóa vào hàng tồn kho làm chi phí lãi trên KQKD thấp hơn thực tế.',
    ],
    creditLens: [
      'Nguồn trả nợ là tiền bán hàng của dự án cụ thể; xem tiến độ bán hàng, tiền người mua trả trước và khoản vay theo dự án.',
      'Tài sản bảo đảm là quyền sử dụng đất và tài sản hình thành từ dự án; lưu ý tài sản đã thế chấp cho trái phiếu.',
      'Khả năng trả lãi theo KQKD có thể bị đánh giá cao quá mức nếu lãi vay được vốn hóa.',
    ],
    notesToRead: ['Hàng tồn kho theo dự án', 'Phải thu khác, trả trước, đặt cọc', 'Vay và trái phiếu (tài sản đảm bảo, đáo hạn)', 'Chi phí đi vay được vốn hóa', 'Giao dịch với bên liên quan'],
  },
  {
    key: 'retail',
    label: 'Bán lẻ và phân phối',
    nsoSector: 'Bán buôn và bán lẻ; sửa chữa ô tô, mô tô, xe máy và xe có động cơ khác',
    businessModel: 'Mua hàng và bán qua chuỗi cửa hàng hoặc kênh phân phối; biên mỏng, lợi nhuận đến từ vòng quay hàng hóa và quy mô; khách lẻ trả tiền ngay.',
    normalTraits: [
      'Số ngày thu tiền rất thấp vì khách trả ngay; chu kỳ tiền mặt có thể âm nhờ nợ nhà cung cấp.',
      'Hệ số thanh toán hiện hành thấp hơn doanh nghiệp sản xuất không nhất thiết là xấu.',
      'Chi phí bán hàng lớn (thuê mặt bằng, nhân viên).',
    ],
    focus: ['dio', 'dpo', 'ccc', 'gross_margin', 'operating_margin', 'asset_turnover', 'roe', 'IS 25 (chi phí bán hàng)'],
    risks: ['Hàng tồn kho lỗi mốt, chậm luân chuyển', 'Đóng cửa hàng hàng loạt', 'Phụ thuộc chính sách tín dụng của nhà cung cấp'],
    creditLens: ['Vay ngắn hạn tài trợ hàng tồn kho; xem vòng quay tồn kho và khả năng tạo tiền khi doanh số giảm.'],
    notesToRead: ['Hàng tồn kho và dự phòng', 'Chi phí bán hàng', 'Cam kết thuê hoạt động', 'Vay ngắn hạn'],
  },
  {
    key: 'food_beverage',
    label: 'Thực phẩm và đồ uống',
    nsoSector: 'Công nghiệp chế biến, chế tạo',
    businessModel: 'Sản xuất hàng tiêu dùng thiết yếu có thương hiệu, phân phối qua đại lý, siêu thị; nhu cầu ổn định, giá nguyên liệu (sữa bột, đường, ngũ cốc) ảnh hưởng biên gộp.',
    normalTraits: ['Biên gộp và dòng tiền ổn định hơn mặt bằng chung.', 'Doanh nghiệp đầu ngành thường ít nợ vay, chi trả cổ tức cao.', 'Chi phí bán hàng, quảng cáo lớn.'],
    focus: ['gross_margin', 'operating_margin', 'roe', 'cfo_to_net_income', 'dio', 'IS 25'],
    risks: ['Giá nguyên liệu nhập khẩu và tỷ giá', 'Cạnh tranh làm giảm thị phần', 'Chi phí quảng cáo khuyến mại tăng'],
    creditLens: ['Dòng tiền ổn định, rủi ro tín dụng thấp; xem khoản vay ngắn hạn nhập nguyên liệu và rủi ro tỷ giá.'],
    notesToRead: ['Hàng tồn kho', 'Chi phí bán hàng', 'Báo cáo bộ phận theo khu vực', 'Giao dịch bên liên quan'],
  },
  {
    key: 'technology',
    label: 'Công nghệ thông tin và viễn thông',
    nsoSector: 'Thông tin và truyền thông',
    businessModel: 'Dịch vụ phần mềm theo dự án, viễn thông, phân phối thiết bị, giáo dục; tài sản chủ yếu là con người, doanh thu dịch vụ ghi nhận theo tiến độ.',
    normalTraits: ['Tài sản cố định thấp với mảng phần mềm; chi phí nhân sự lớn.', 'Phải thu theo dự án, có thể có doanh thu chưa xuất hóa đơn.', 'Viễn thông thì ngược lại: tài sản hạ tầng lớn.'],
    focus: ['operating_margin', 'roe', 'dso', 'cfo_to_net_income', 'net_debt'],
    risks: ['Phụ thuộc khách hàng lớn nước ngoài và tỷ giá', 'Ghi nhận doanh thu theo tiến độ dự án', 'Chi phí nhân sự tăng nhanh hơn doanh thu'],
    creditLens: ['Ít tài sản hữu hình để thế chấp; nguồn trả nợ là dòng tiền hoạt động và quyền đòi nợ.'],
    notesToRead: ['Phải thu khách hàng', 'Doanh thu theo mảng (báo cáo bộ phận)', 'Đầu tư vào công ty liên kết'],
  },
  {
    key: 'transport_logistics',
    label: 'Vận tải, cảng biển, logistics, hàng không',
    nsoSector: 'Vận tải kho bãi',
    businessModel: 'Khai thác tài sản vận tải (tàu, máy bay, cảng, kho) và thu phí theo sản lượng; chi phí nhiên liệu, khấu hao và lãi vay lớn.',
    normalTraits: ['Tài sản cố định lớn, khấu hao lớn; EBITDA là thước đo chính.', 'Thuê tài chính và vay mua phương tiện bằng ngoại tệ phổ biến.'],
    focus: ['net_debt_to_ebitda', 'interest_coverage', 'dscr', 'ebitda', 'asset_turnover', 'cfo_to_net_income'],
    risks: ['Giá nhiên liệu và cước vận tải biến động', 'Nợ vay ngoại tệ và chênh lệch tỷ giá', 'Tài sản cũ cần thay thế'],
    creditLens: ['Tài sản bảo đảm là chính phương tiện; xem lịch trả nợ so với dòng tiền và giá trị còn lại của tài sản.'],
    notesToRead: ['Tài sản cố định và thuê tài chính', 'Vay (ngoại tệ, tài sản đảm bảo)', 'Chênh lệch tỷ giá'],
  },
  {
    key: 'agriculture_seafood',
    label: 'Nông nghiệp, chăn nuôi và thủy sản',
    nsoSector: 'Nông nghiệp, lâm nghiệp và thuỷ sản',
    businessModel: 'Nuôi trồng, chế biến và xuất khẩu; phụ thuộc mùa vụ, dịch bệnh, giá nông sản và thị trường xuất khẩu.',
    normalTraits: ['Hàng tồn kho lớn (cá, gia súc, cây trồng dở dang) và theo mùa vụ.', 'Vay ngắn hạn lớn tài trợ vốn lưu động, thường bằng ngoại tệ với doanh nghiệp xuất khẩu.'],
    focus: ['dio', 'ccc', 'gross_margin', 'current_ratio', 'debt_to_equity', 'interest_coverage'],
    risks: ['Dịch bệnh, thời tiết', 'Thuế chống bán phá giá ở thị trường xuất khẩu', 'Đánh giá hàng tồn kho sinh học'],
    creditLens: ['Hạn mức vốn lưu động theo mùa vụ; tài sản bảo đảm là hàng tồn kho và khoản phải thu xuất khẩu.'],
    notesToRead: ['Hàng tồn kho và dự phòng', 'Vay ngắn hạn', 'Doanh thu theo thị trường'],
  },
  {
    key: 'pharma_healthcare',
    label: 'Dược phẩm và y tế',
    nsoSector: 'Công nghiệp chế biến, chế tạo',
    businessModel: 'Sản xuất và phân phối thuốc qua kênh bệnh viện (đấu thầu) và nhà thuốc; nhu cầu ổn định, biên gộp khá.',
    normalTraits: ['Kênh bệnh viện có thời gian thu tiền dài.', 'Chi phí bán hàng lớn.'],
    focus: ['gross_margin', 'dso', 'dio', 'roe', 'cfo_to_net_income'],
    risks: ['Kết quả đấu thầu thuốc', 'Nợ đọng từ bệnh viện', 'Hàng cận hạn sử dụng'],
    creditLens: ['Xem tuổi nợ phải thu bệnh viện và khả năng thanh toán ngắn hạn.'],
    notesToRead: ['Phải thu và dự phòng', 'Hàng tồn kho', 'Chi phí bán hàng'],
  },
  {
    key: 'textiles_apparel',
    label: 'Dệt may và da giày',
    nsoSector: 'Công nghiệp chế biến, chế tạo',
    businessModel: 'Gia công hoặc sản xuất xuất khẩu theo đơn hàng của nhãn hàng nước ngoài; biên mỏng, phụ thuộc đơn hàng và tỷ giá.',
    normalTraits: ['Vay ngắn hạn ngoại tệ tài trợ nguyên liệu.', 'Doanh thu chủ yếu bằng USD.'],
    focus: ['gross_margin', 'dso', 'dio', 'current_ratio', 'interest_coverage'],
    risks: ['Đơn hàng giảm theo chu kỳ tiêu dùng ở Mỹ, EU', 'Quy tắc xuất xứ', 'Chi phí nhân công tăng'],
    creditLens: ['Tài trợ theo đơn hàng xuất khẩu (L/C); xem tập trung khách hàng.'],
    notesToRead: ['Phải thu khách hàng nước ngoài', 'Vay ngắn hạn ngoại tệ', 'Chênh lệch tỷ giá'],
  },
  {
    key: 'industrial_manufacturing',
    label: 'Sản xuất công nghiệp khác',
    nsoSector: 'Công nghiệp chế biến, chế tạo',
    businessModel: 'Sản xuất hàng công nghiệp, thiết bị, linh kiện bán cho doanh nghiệp khác.',
    normalTraits: ['Cơ cấu tài sản phụ thuộc mức độ thâm dụng vốn của sản phẩm.'],
    focus: ['gross_margin', 'ccc', 'current_ratio', 'debt_to_equity', 'interest_coverage', 'cfo_to_net_income'],
    risks: ['Tập trung khách hàng', 'Giá nguyên vật liệu', 'Công suất nhàn rỗi'],
    creditLens: ['Tài trợ vốn lưu động và đầu tư máy móc; tài sản bảo đảm là máy móc, nhà xưởng.'],
    notesToRead: ['Hàng tồn kho', 'Tài sản cố định', 'Vay và tài sản đảm bảo'],
  },
  {
    key: 'financial_unsupported',
    label: 'Ngân hàng, chứng khoán, bảo hiểm (chưa hỗ trợ)',
    nsoSector: 'Hoạt động tài chính, ngân hàng và bảo hiểm',
    businessModel: 'Kinh doanh tiền tệ, chứng khoán hoặc bảo hiểm; báo cáo theo mẫu riêng.',
    normalTraits: ['Mẫu báo cáo khác Thông tư 200/202 nên mã số dòng không khớp với bộ máy tính chỉ số của ứng dụng.'],
    focus: [],
    risks: ['Các chỉ số doanh nghiệp sản xuất (thanh toán hiện hành, vòng quay tồn kho, Altman, Beneish) không áp dụng.'],
    creditLens: ['Không áp dụng khung phân tích tín dụng doanh nghiệp phi tài chính.'],
    notesToRead: [],
    unsupported: true,
  },
  {
    key: 'other',
    label: 'Ngành khác / chưa xác định',
    nsoSector: null,
    businessModel: 'Chưa xác định; mô hình kinh doanh cần được mô tả từ phần "Đặc điểm hoạt động" trong thuyết minh.',
    normalTraits: [],
    focus: ['gross_margin', 'roe', 'cfo_to_net_income', 'debt_to_equity', 'interest_coverage', 'current_ratio'],
    risks: [],
    creditLens: [],
    notesToRead: ['Đặc điểm hoạt động', 'Vay và tài sản đảm bảo', 'Giao dịch với bên liên quan'],
  },
];

export const INDUSTRY_KEYS = INDUSTRIES.map((i) => i.key) as IndustryKey[];

export function getIndustry(key: string | null | undefined): IndustryProfile {
  return INDUSTRIES.find((i) => i.key === key) ?? INDUSTRIES.find((i) => i.key === 'other')!;
}
