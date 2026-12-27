/**
 * Mail services where anybody can get an address. Their owner could prove the
 * domain, but an address there says nothing about where a person works
 * (BES-766). A service that is missing here is still not open to others: only
 * whoever controls its DNS could add it.
 */
const PUBLIC_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  // Google, Microsoft, Yahoo, Apple
  'gmail.com', 'googlemail.com', 'msn.com', 'passport.com', 'live.com',
  'live.ca', 'live.cl', 'live.cn', 'live.co.uk', 'live.co.za', 'live.com.ar',
  'live.com.au', 'live.com.mx', 'live.com.my', 'live.com.pt', 'live.com.sg',
  'live.de', 'live.dk', 'live.fi', 'live.fr', 'live.ie', 'live.in', 'live.it',
  'live.jp', 'live.nl', 'live.no', 'live.ru', 'live.se', 'windowslive.com',
  'ymail.com', 'rocketmail.com', 'myyahoo.com', 'aol.com', 'aim.com',
  'verizon.net', 'icloud.com', 'me.com', 'mac.com',
  // Addresses that forward to another mailbox
  'privaterelay.appleid.com', 'duck.com', 'mozmail.com', 'simplelogin.com',
  'simplelogin.co', 'simplelogin.io', 'aleeas.com', 'slmail.me', '8alias.com',
  'passmail.net', 'passmail.com', 'passinbox.com', 'addy.io', 'anonaddy.com',
  'anonaddy.me', '33mail.com', 'erine.email', 'firefox.com',
  'users.noreply.github.com',
  // Independent services
  'proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me', 'tutanota.com',
  'tutanota.de', 'tutamail.com', 'tuta.com', 'tuta.io', 'keemail.me',
  'fastmail.com', 'fastmail.fm', 'fastmail.us', 'sent.com', 'hey.com',
  'mail.com', 'email.com', 'usa.com', 'post.com', 'europe.com', 'asia.com',
  'consultant.com', 'engineer.com', 'myself.com', 'zoho.com', 'zoho.eu',
  'zohomail.com', 'zohomail.eu', 'hushmail.com', 'hush.com', 'mailfence.com',
  'posteo.de', 'posteo.net', 'mailbox.org', 'runbox.com', 'startmail.com',
  'disroot.org', 'riseup.net', 'inbox.com', 'gawab.com', 'lycos.com',
  'lavabit.com', 'ctemplar.com', 'skiff.com', 'cock.li', 'airmail.cc',
  'onmail.com', 'titan.email', 'mail2world.com', 'excite.com',
  'rediffmail.com', 'opayq.com',
  // Ukraine
  'ukr.net', 'i.ua', 'meta.ua', 'bigmir.net', 'email.ua', 'online.ua',
  'ua.fm', 'mail.ua', 'e-mail.ua', '3g.ua', 'football.ua',
  // Other countries
  'mail.ru', 'bk.ru', 'inbox.ru', 'list.ru', 'internet.ru', 'rambler.ru',
  'ya.ru', 'narod.ru', 'seznam.cz', 'email.cz', 'centrum.cz', 'atlas.cz',
  'volny.cz', 'post.cz', 'azet.sk', 'zoznam.sk', 'centrum.sk', 'wp.pl',
  'o2.pl', 'onet.pl', 'onet.eu', 'op.pl', 'interia.pl', 'interia.eu',
  'poczta.fm', 'gazeta.pl', 'tlen.pl', 'poczta.onet.pl', 'web.de',
  't-online.de', 'freenet.de', 'arcor.de', 'email.de', 'online.de', 'mail.de',
  'laposte.net', 'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'neuf.fr',
  'bbox.fr', 'libero.it', 'virgilio.it', 'tiscali.it', 'alice.it', 'tim.it',
  'tin.it', 'tiscali.co.uk', 'btinternet.com', 'talktalk.net', 'sky.com',
  'virginmedia.com', 'ntlworld.com', 'blueyonder.co.uk', 'terra.com.br',
  'uol.com.br', 'bol.com.br', 'ig.com.br', 'r7.com', 'globo.com',
  'globomail.com', 'qq.com', 'foxmail.com', 'vip.qq.com', '163.com',
  'vip.163.com', '126.com', 'yeah.net', 'sina.com', 'sina.cn', 'sohu.com',
  'aliyun.com', '139.com', '189.cn', 'wo.cn', 'tom.com', 'naver.com',
  'daum.net', 'hanmail.net', 'kakao.com', 'nate.com', 'docomo.ne.jp',
  'ezweb.ne.jp', 'softbank.ne.jp', 'i.softbank.jp', 'walla.co.il',
  'walla.com', 'abv.bg', 'mail.bg', 'dir.bg', 'freemail.hu', 'citromail.hu',
  'indamail.hu', 'telenet.be', 'skynet.be', 'ziggo.nl', 'kpnmail.nl',
  'planet.nl', 'hetnet.nl', 'xs4all.nl', 'bluewin.ch', 'inbox.lv', 'mail.ee',
  'delfi.lt', 'comcast.net', 'xfinity.com', 'att.net', 'sbcglobal.net',
  'bellsouth.net', 'cox.net', 'charter.net', 'spectrum.net', 'earthlink.net',
  'juno.com', 'netzero.net', 'optonline.net', 'shaw.ca', 'rogers.com',
  'sympatico.ca', 'bell.net', 'telus.net', 'videotron.ca', 'bigpond.com',
  'bigpond.net.au', 'optusnet.com.au', 'iinet.net.au', 'xtra.co.nz',
  // Throwaway mailboxes
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net',
  'guerrillamail.org', 'sharklasers.com', 'grr.la', 'yopmail.com',
  'yopmail.fr', 'yopmail.net', '10minutemail.com', 'temp-mail.org',
  'tempmail.com', 'tempmail.plus', 'temp-mail.io', 'throwawaymail.com',
  'trashmail.com', 'trashmail.de', 'dispostable.com', 'getnada.com',
  'maildrop.cc', 'mailnesia.com', 'mintemail.com', 'moakt.com', 'emailondeck.com',
  'fakeinbox.com', 'mohmal.com', 'discard.email', 'spamgourmet.com',
  'mailcatch.com', 'tempr.email', 'burnermail.io', '1secmail.com', 'mail.tm',
])

/** Services with one domain for each country, such as `yahoo.co.uk`. */
const PUBLIC_MAIL_BRAND_PATTERN
  = /^(?:yahoo|hotmail|outlook|gmx|yandex|gmail)\.(?:com?\.)?[a-z]{2,3}$/

export function isPublicMailDomain(domain: string): boolean {
  return PUBLIC_MAIL_DOMAINS.has(domain)
    || PUBLIC_MAIL_BRAND_PATTERN.test(domain)
}
