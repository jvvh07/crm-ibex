const { test } = require('node:test');
const assert = require('node:assert/strict');
const contacts = require('../js/whatsapp-contacts.js');
test('phone matching normalizes Brazilian formatting and rejects unknown identities', () => {
  assert.equal(contacts.phone('(47) 99999-1234'), '+5547999991234');
  assert.equal(contacts.phone('+5547999991234'), '+5547999991234');
  assert.equal(contacts.phone('123@lid'), null);
  assert.equal(contacts.phone(''), null);
});
test('matching never returns another team and accepts email or normalized phone', () => {
  const rows = [{id:'foreign',team_id:'b',phone:'+5547999991234'}, {id:'own',team_id:'a',phone:'(47) 99999-1234'}];
  assert.equal(contacts.match(rows, {phone:'+5547999991234'}, 'a').id, 'own');
  assert.equal(contacts.match(rows, {phone:'+5547999991234'}, 'c'), null);
  assert.equal(contacts.match([{id:'email',team_id:'a',email:'ANA@test.example'}], {email:' ana@test.example '}, 'a').id, 'email');
});
test('save validation requires a real name, valid phone and known destination', () => {
  assert.throws(() => contacts.validate({name:'',phone:'+5547999991234',destination:'contact'}));
  assert.throws(() => contacts.validate({name:'Ana',phone:'123@lid',destination:'contact'}));
  assert.throws(() => contacts.validate({name:'Ana',phone:'+5547999991234',destination:'unknown'}));
  assert.equal(contacts.validate({name:' Ana ',phone:'(47) 99999-1234',destination:'contact'}).name, 'Ana');
});
