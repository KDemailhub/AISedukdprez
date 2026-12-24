import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Section, Text } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

interface Props {
  firstName?: string
  otp?: string
  expiresIn?: string
}

const Email = ({ firstName, otp = '------', expiresIn = '10 minutes' }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your verification code</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Verify your email</Heading>
        <Text style={text}>{firstName ? `Hi ${firstName},` : 'Hi there,'}</Text>
        <Text style={text}>Use the code below to complete your access request.</Text>
        <Section style={codeBox}><Text style={code}>{otp}</Text></Section>
        <Text style={muted}>This code expires in {expiresIn}. If you didn’t request access, you can ignore this email.</Text>
        <Text style={muted}>— Kartik Dholakia</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'Your verification code',
  displayName: 'Access request verification code',
  previewData: { firstName: 'Jane', otp: '123456', expiresIn: '10 minutes' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: 'Helvetica, Arial, sans-serif' }
const container = { padding: '32px 28px', maxWidth: '560px' }
const h1 = { fontSize: '22px', color: '#0f172a', margin: '0 0 16px' }
const text = { fontSize: '15px', color: '#334155', lineHeight: '24px' }
const codeBox = { background: '#f1f5f9', borderRadius: '10px', padding: '18px', textAlign: 'center' as const, margin: '20px 0' }
const code = { fontSize: '30px', letterSpacing: '10px', fontWeight: 700, color: '#0f8ea0', margin: 0 }
const muted = { fontSize: '13px', color: '#64748b', lineHeight: '20px' }
