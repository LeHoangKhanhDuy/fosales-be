const field = (tag: string, value: string) => tag + String(value.length).padStart(2, '0') + value;

function crc16(payload: string) {
  let crc = 0xffff;
  for (const char of payload) {
    crc ^= char.charCodeAt(0) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function vietQr(
  { bin, account }: { bin: string; account: string },
  amount: number,
  code: string,
) {
  if (
    !/^[0-9]{6}$/.test(bin) ||
    !/^[0-9]{4,19}$/.test(account) ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !/^[A-Za-z0-9-]{1,20}$/.test(code)
  )
    return '';
  const recipient = field('00', bin) + field('01', account);
  const merchant = field('00', 'A000000727') + field('01', recipient) + field('02', 'QRIBFTTA');
  const payload =
    '000201010212' +
    field('38', merchant) +
    '5303704' +
    field('54', String(amount)) +
    '5802VN' +
    field('62', field('08', code)) +
    '6304';
  return payload + crc16(payload);
}
