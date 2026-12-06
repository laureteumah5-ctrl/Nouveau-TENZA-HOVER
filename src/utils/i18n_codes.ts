// Texts of the « Codes » phone app and of the administrators' gifts. German
// and Japanese use the English texts.
type Dict = Record<string, string>;

const fr: Dict = {
  app_d_codes: 'Entrer un code et gagner une récompense',
  app_o_codes: 'Codes promo',
  code_title: 'Code cadeau',
  code_intro: 'Entre un code pour recevoir sa récompense. Chaque code ne marche qu’une fois par compte, jusqu’au 11 janvier 2027.',
  code_placeholder: 'TON CODE',
  code_redeem: 'Valider',
  code_used: 'Codes déjà utilisés',
  code_ok_board: 'Code accepté : le {name} est dans ton garage !',
  code_ok_money: 'Code accepté : {amount} ajoutés à ton compte !',
  code_err_empty: 'Entre un code.',
  code_err_unknown: 'Ce code n’existe pas.',
  code_err_used: 'Tu as déjà utilisé ce code.',
  code_err_notYet: 'Ce code marche à partir de la semaine de Noël (dès le 21 décembre).',
  code_err_expired: 'Ce code a expiré : les codes marchaient jusqu’au 11 janvier 2027.',
  code_err_owned: 'Tu as déjà ce hoverboard : garde le code pour plus tard… (il n’a pas été utilisé).',
  grant_received: '🎁 Cadeau de l’équipe TENZA : {amount}{note}',
};
const en: Dict = {
  app_d_codes: 'Enter a code and win a reward',
  app_o_codes: 'Promo codes',
  code_title: 'Gift code',
  code_intro: 'Enter a code to get its reward. Each code works once per account, until January 11, 2027.',
  code_placeholder: 'YOUR CODE',
  code_redeem: 'Redeem',
  code_used: 'Codes already used',
  code_ok_board: 'Code accepted: the {name} is in your garage!',
  code_ok_money: 'Code accepted: {amount} added to your account!',
  code_err_empty: 'Enter a code.',
  code_err_unknown: 'This code does not exist.',
  code_err_used: 'You have already used this code.',
  code_err_notYet: 'This code works from Christmas week (from December 21).',
  code_err_expired: 'This code has expired: codes worked until January 11, 2027.',
  code_err_owned: 'You already own this hoverboard (the code was not used).',
  grant_received: '🎁 Gift from the TENZA team: {amount}{note}',
};
const es: Dict = {
  app_d_codes: 'Introduce un código y gana una recompensa',
  app_o_codes: 'Códigos promocionales',
  code_title: 'Código regalo',
  code_intro: 'Introduce un código para recibir su recompensa. Cada código funciona una vez por cuenta, hasta el 11 de enero de 2027.',
  code_placeholder: 'TU CÓDIGO',
  code_redeem: 'Canjear',
  code_used: 'Códigos ya usados',
  code_ok_board: 'Código aceptado: ¡el {name} está en tu garaje!',
  code_ok_money: 'Código aceptado: ¡{amount} añadidos a tu cuenta!',
  code_err_empty: 'Introduce un código.',
  code_err_unknown: 'Este código no existe.',
  code_err_used: 'Ya has usado este código.',
  code_err_notYet: 'Este código funciona a partir de la semana de Navidad (desde el 21 de diciembre).',
  code_err_expired: 'Este código ha caducado: los códigos funcionaban hasta el 11 de enero de 2027.',
  code_err_owned: 'Ya tienes este hoverboard (el código no se ha usado).',
  grant_received: '🎁 Regalo del equipo TENZA: {amount}{note}',
};

export const CODES_TRANSLATIONS = { fr, en, es, de: en, ja: en };
