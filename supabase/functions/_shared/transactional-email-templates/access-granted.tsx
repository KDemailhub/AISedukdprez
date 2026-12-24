import * as React from 'npm:react@18.3.1'
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

interface Props {
  firstName?: string
  appUrl?: string
}

const Email = ({ firstName, appUrl = 'https://edu.inkd.snaponbraces.com' }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your access has been approved</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Access approved</Heading>
        <Text style={text}>{firstName ? `Hi ${firstName},` : 'Hi there,'}</Text>
        <Text style={text}>Your account has been approved. You can now sign in and start exploring the courses.</Text>
        <Button href={appUrl} style={button}>Sign in</Button>
        <Text style={muted}>— Kartik Dholakia</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'Your access has been approved',
  displayName: 'Access granted',
  previewData: { firstName: 'Jane' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: 'Helvetica, Arial, sans-serif' }
const container = { padding: '32px 28px', maxWidth: '560px' }
const h1 = { fontSize: '22px', color: '#0f172a', margin: '0 0 16px' }
const text = { fontSize: '15px', color: '#334155', lineHeight: '24px' }
const button = { background: '#0f8ea0', color: '#ffffff', borderRadius: '8px', padding: '12px 22px', fontSize: '15px', display: 'inline-block', margin: '18px 0' }
const muted = { fontSize: '13px', color: '#64748b', lineHeight: '20px' }
