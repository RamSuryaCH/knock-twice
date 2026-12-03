# ADR-0001: EC2 behind CloudFront for the relay

- **Status**: Accepted
- **Date**: 2026-12-03
- **Deciders**: Ram Surya Chelluboyina

## Context

Pairing two phones needs a server that holds WebSocket connections and keeps rooms in
memory (`knock-twice-core` R7, `pairing-protocol`). The first deploy went to Vercel, which
cannot hold WebSockets, so no room code or QR code was ever issued. The target account is
an AWS Organizations member whose service control policy blocks several regions and
services, for example App Runner and every region except `ap-southeast-2` that was tried.

## Decision

We will run the existing production server as a systemd service on one EC2 instance and
put a CloudFront distribution in front of it for HTTPS and WebSockets. Infrastructure is a
single CloudFormation template; releases are a tarball in a private S3 bucket.

## Options considered

| Option | Pros | Cons |
|--------|------|------|
| EC2 + CloudFront (chosen) | Works under the account's policies, WebSockets and TLS with no domain, cheap, no code change | Single instance, plain HTTP between CloudFront and the instance |
| ECS Fargate + ALB | Managed containers | Needs a domain and certificate for HTTPS, no Docker locally, higher fixed cost |
| App Runner | Simplest | Denied by the organisation policy |
| API Gateway WebSocket + Lambda + DynamoDB | Fully serverless | Rewrites about 1,000 lines of reviewed relay logic |
| Vercel static + relay elsewhere | Keeps a static front door | Two hosts to keep in sync, still needs a WebSocket host; the Vercel project was deleted |

## Consequences

Rooms are lost if the process restarts, which the client already tolerates. Scaling out
would need a shared room store first. The CloudFront to origin hop is unencrypted but
restricted to CloudFront addresses; an ALB or VPC origin would close that gap.
