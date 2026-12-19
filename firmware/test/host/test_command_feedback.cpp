#include "protocol/command_feedback.h"
#include <cassert>
#include <iostream>

int main(){
    assert(commandFeedbackForParseResult(CommandParseResult::Valid)==CommandFeedback::None);
    assert(commandFeedbackForParseResult(CommandParseResult::InvalidJson)==CommandFeedback::Invalid);
    assert(commandFeedbackForParseResult(CommandParseResult::InvalidCorrelation)==CommandFeedback::Invalid);
    assert(commandFeedbackForParseResult(CommandParseResult::SchemaError)==CommandFeedback::Invalid);
    assert(commandFeedbackForParseResult(CommandParseResult::UnknownCommand)==CommandFeedback::Invalid);

    assert(commandFeedbackForTimeResult(CommandTimeResult::Allowed)==CommandFeedback::Valid);
    assert(commandFeedbackForTimeResult(CommandTimeResult::TimeNotValid)==CommandFeedback::Invalid);
    assert(commandFeedbackForTimeResult(CommandTimeResult::IssuedInFuture)==CommandFeedback::Invalid);
    assert(commandFeedbackForTimeResult(CommandTimeResult::Expired)==CommandFeedback::Invalid);
    assert(commandFeedbackForTimeResult(CommandTimeResult::InvalidWindow)==CommandFeedback::Invalid);
    std::cout<<"command_feedback: protocol-invalid and valid routes passed\n";
}
