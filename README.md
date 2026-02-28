<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Gmail OAuth (dev + ngrok)

### 1. Configure environment

Use `.env.example` as reference and set at least:

- `GMAIL_CLIENT_ID`
- `GMAIL_CLIENT_SECRET`
- `GMAIL_USER_EMAIL`
- `GMAIL_OAUTH_REDIRECT_URI`
- `REDIS_URL`
- `PUBSUB_VERIFICATION_TOKEN`

For ngrok, prefer a stable subdomain and keep:

- `GMAIL_OAUTH_REDIRECT_URI=https://<your-static-ngrok>.ngrok-free.app/gmail/oauth/callback`

### 2. Google Cloud OAuth setup (required)

In the same GCP project as `GMAIL_CLIENT_ID`:

1. Open `APIs & Services -> OAuth consent screen`.
2. Keep app in `Testing` (for dev) and add your account in `Test users`.
3. Open `APIs & Services -> Credentials -> OAuth 2.0 Client IDs`.
4. Add exact redirect URI:
   `https://<your-static-ngrok>.ngrok-free.app/gmail/oauth/callback`

If this is missing, Google will block login with `Error 403: access_denied`.

### 3. Bootstrap refresh token

1. Call `GET /gmail/auth-url` and open `authUrl`.
2. Complete Google consent.
3. Google redirects to `GET /gmail/oauth/callback?code=...&state=...`.
4. Backend saves refresh token in Redis (`GMAIL_REFRESH_TOKEN_REDIS_KEY`).

### 4. Verify integration

After callback succeeds:

1. `GET /gmail/labels` should return labels (`200`).
2. If token is still missing, API returns `409` with bootstrap instructions.

### Common 403 causes

- Logged with an account not listed as `Test user`.
- `GMAIL_CLIENT_ID` points to a different GCP project than the one you edited.
- Redirect URI mismatch between app env and OAuth client settings.
- Using rotating ngrok URL without updating Google redirect URI.

## Testing CaveiraTech flow with another sender

- Production sender is fixed to `newsletter@caveiratech.com`.
- Configure senders via `NEWSLETTER_FLOWS_JSON` with flow priority.
  First match wins by `priority` (lower value = higher priority).
- The message still needs to arrive under the configured newsletter label
  (`GMAIL_NEWSLETTER_LABEL_ID`) so watch/history processing can pick it up.

### Multi-sender config example

`NEWSLETTER_FLOWS_JSON` format:

```json
{
  "flows": [
    {
      "id": "caveiratech",
      "enabled": true,
      "type": "caveiratech",
      "priority": 100,
      "primarySenders": ["newsletter@caveiratech.com"],
      "testSenders": ["sender@example.com"]
    }
  ]
}
```

### If "nothing happens" after sending email

1. Confirm message was delivered to the same inbox configured in `GMAIL_USER_EMAIL`.
2. Confirm that message received the watched label id (`GMAIL_NEWSLETTER_LABEL_ID`).
3. Confirm Pub/Sub push is reaching `POST /webhooks/gmail`.
4. Confirm refresh token exists in Redis key `GMAIL_REFRESH_TOKEN_REDIS_KEY`.
5. Confirm sender is allowed:
   - by flow config in `NEWSLETTER_FLOWS_JSON`

You should now see logs for:
- webhook receipt + decoded `historyId`
- history delta message count
- sender accepted/skipped reason
- EPUB generation outcome

## Pub/Sub webhook token

- `PUBSUB_VERIFICATION_TOKEN` is optional.
- If configured, `/webhooks/gmail` validates `?token=` or `x-webhook-token`.
- If missing, webhook requests are accepted without token validation (not recommended for public environments).

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
