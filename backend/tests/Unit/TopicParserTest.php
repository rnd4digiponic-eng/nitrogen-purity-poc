<?php
namespace Tests\Unit;
use App\Domain\Messaging\TopicParser;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;
class TopicParserTest extends TestCase {#[Test]public function it_accepts_only_three_final_topic_segments():void{$this->assertSame(['hardware_id'=>'a1b2c3d4e5f6','kind'=>'event'],TopicParser::parse('nitropurity/a1b2c3d4e5f6/event'));$this->expectException(\InvalidArgumentException::class);TopicParser::parse('nitropurity/v2/a1b2c3d4e5f6/event');}}
