/**
 * dns.mjs: a stand-in for the name service, for the tests and the local copy: every domain takes mail, but
 * those in `none`, which have no record at all, and those in `mute`, for which no answer comes.
 */

const failure = (code) => Object.assign(new Error(code), { code });

export function createFakeResolver({ none = ['nomail.example.com'], mute = ['quiet.example.com'] } = {}) {
  const asked = [];
  const answer = async (domain, records) => {
    if (mute.includes(domain)) throw failure('ETIMEOUT');
    if (none.includes(domain)) throw failure('ENOTFOUND');
    return records;
  };
  return {
    none,
    mute,
    asked,
    resolveMx: (domain) => {
      asked.push(domain);
      return answer(domain, [{ exchange: `mail.${domain}`, priority: 10 }]);
    },
    resolve4: (domain) => answer(domain, ['192.0.2.1']),
    resolve6: (domain) => answer(domain, ['2001:db8::1']),
  };
}
