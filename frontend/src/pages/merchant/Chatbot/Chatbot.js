import React from 'react';
import { useParams } from 'react-router-dom';
import ChatbotHome from './ChatbotHome';
import ChatbotBuilder from './ChatbotBuilder';
import ChatbotOverview from './ChatbotOverview';
import './Chatbot.css';

export default function Chatbot({ view, admin }) {
  const { id } = useParams();
  return (
    <div className="container merchant-data-page chatbot-page">
      {view === 'builder' ? <ChatbotBuilder key={id || 'new'} id={id} admin={admin} />
        : view === 'overview' ? <ChatbotOverview key={id} id={id} admin={admin} />
          : <ChatbotHome admin={admin} />}
    </div>
  );
}
