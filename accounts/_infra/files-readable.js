// Runs in CloudFront on every file it hands out: lets a title, on its own address, fetch the file and
// read it. Who gets the file at all is decided before, by the ticket.
function handler(event) {
  var response = event.response;
  response.headers['access-control-allow-origin'] = { value: '*' };
  return response;
}
